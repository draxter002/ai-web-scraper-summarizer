import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import * as cheerio from "cheerio";

export const FETCH_TIMEOUT_MS = 10_000;
export const MAX_TEXT_CHARS = 15_000;
export const MIN_TEXT_CHARS = 100;
export const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB cap to protect memory

export type ScraperErrorCode =
  | "INVALID_URL"
  | "BLOCKED_URL"
  | "TIMEOUT"
  | "UNREACHABLE"
  | "NON_HTML"
  | "TOO_LITTLE_TEXT";

export class ScraperError extends Error {
  readonly code: ScraperErrorCode;
  readonly status: number;

  constructor(code: ScraperErrorCode, message: string, status: number) {
    super(message);
    this.name = "ScraperError";
    this.code = code;
    this.status = status;
  }
}

export interface ScrapedPage {
  url: string;
  title: string;
  text: string;
  truncated: boolean;
}

/**
 * Checks whether an IPv4 address belongs to a private, loopback, link-local,
 * or otherwise non-publicly-routable range.
 */
function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;

  if (a === 0) return true; // 0.0.0.0/8 ("this" network)
  if (a === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 (IETF protocol)
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved

  return false;
}

/**
 * Checks whether an IPv6 address belongs to loopback, link-local, unique-local,
 * unspecified, multicast, or IPv4-mapped private ranges.
 */
function isPrivateIPv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().split("%")[0];

  if (ip === "::" || ip === "::1") return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice(7);
    if (isIP(mapped) === 4) {
      return isPrivateIPv4(mapped);
    }
    // Hex-encoded IPv4-mapped form like ::ffff:7f00:1
    const hexParts = mapped.split(":");
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0], 16);
      const lo = Number.parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateIPv4(ipv4);
      }
    }
  }

  // Unique local addresses (fc00::/7 -> fc00..fdff)
  if (ip.startsWith("fc") || ip.startsWith("fd")) return true;

  // Link-local addresses (fe80::/10 -> fe80..febf)
  if (/^fe[89ab][0-9a-f]:/i.test(ip) || /^fe[89ab][0-9a-f]$/i.test(ip)) return true;

  // Multicast (ff00::/8)
  if (ip.startsWith("ff")) return true;

  return false;
}

function isPrivateOrInternalIP(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateIPv4(ip);
  if (version === 6) return isPrivateIPv6(ip);
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, "");
  if (!lower) return true;

  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower.endsWith(".arpa")
  ) {
    return true;
  }

  // Strip IPv6 brackets if present
  const unwrapped = lower.startsWith("[") && lower.endsWith("]") ? lower.slice(1, -1) : lower;
  if (isIP(unwrapped) !== 0) {
    return isPrivateOrInternalIP(unwrapped);
  }

  return false;
}

/**
 * Validates that a URL uses http/https and does not target localhost,
 * internal hostnames, or private/internal IP addresses (including via DNS).
 */
export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ScraperError("INVALID_URL", "Please enter a webpage URL.", 400);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ScraperError(
      "INVALID_URL",
      "Please enter a valid URL starting with http:// or https://.",
      400
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ScraperError(
      "INVALID_URL",
      "Only http:// and https:// URLs are supported.",
      400
    );
  }

  if (!parsed.hostname) {
    throw new ScraperError("INVALID_URL", "The URL is missing a valid domain name.", 400);
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new ScraperError(
      "BLOCKED_URL",
      "Localhost and private or internal network addresses are not allowed.",
      400
    );
  }

  // Resolve DNS to block hostnames that point to private/internal IPs
  const unwrappedHost =
    parsed.hostname.startsWith("[") && parsed.hostname.endsWith("]")
      ? parsed.hostname.slice(1, -1)
      : parsed.hostname;

  if (isIP(unwrappedHost) === 0) {
    let records: Array<{ address: string }>;
    try {
      records = await lookup(unwrappedHost, { all: true });
    } catch {
      throw new ScraperError(
        "UNREACHABLE",
        "Could not resolve the website address. Please check the URL and try again.",
        502
      );
    }

    if (records.length === 0 || records.some((r) => isPrivateOrInternalIP(r.address))) {
      throw new ScraperError(
        "BLOCKED_URL",
        "Localhost and private or internal network addresses are not allowed.",
        400
      );
    }
  }

  return parsed;
}

/**
 * Fetches a public URL safely, validating every redirect hop, enforcing a
 * 10-second total timeout, and checking for HTML content.
 */
async function fetchHtmlWithSafeRedirects(initialUrl: URL): Promise<{ finalUrl: string; html: string }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    let currentUrl = initialUrl;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      let response: Response;
      try {
        response = await fetch(currentUrl.toString(), {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (compatible; WebSummarizerBot/1.0; +https://vercel.com)",
            Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
          },
        });
      } catch (err) {
        if (controller.signal.aborted) {
          throw new ScraperError(
            "TIMEOUT",
            "The webpage took longer than 10 seconds to respond.",
            504
          );
        }
        const message = err instanceof Error ? err.message : "Network error";
        throw new ScraperError(
          "UNREACHABLE",
          `Could not reach the webpage (${message}).`,
          502
        );
      }

      // Handle redirects manually so each destination is validated against SSRF rules
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          throw new ScraperError(
            "UNREACHABLE",
            "The webpage returned an invalid redirect.",
            502
          );
        }

        if (hop === MAX_REDIRECTS) {
          throw new ScraperError(
            "UNREACHABLE",
            "Too many redirects while trying to reach the webpage.",
            502
          );
        }

        let nextRawUrl: string;
        try {
          nextRawUrl = new URL(location, currentUrl).toString();
        } catch {
          throw new ScraperError(
            "UNREACHABLE",
            "The webpage redirected to an invalid URL.",
            502
          );
        }

        currentUrl = await validatePublicHttpUrl(nextRawUrl);
        continue;
      }

      if (!response.ok) {
        if (response.status === 404) {
          throw new ScraperError(
            "UNREACHABLE",
            "The webpage was not found (HTTP 404).",
            422
          );
        }
        throw new ScraperError(
          "UNREACHABLE",
          `The webpage returned an error (HTTP ${response.status}).`,
          422
        );
      }

      const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
      const isHtml =
        contentType.includes("text/html") ||
        contentType.includes("application/xhtml+xml");

      if (!isHtml) {
        const displayType = contentType.split(";")[0].trim() || "unknown";
        throw new ScraperError(
          "NON_HTML",
          `This link points to non-HTML content (${displayType}). Only standard HTML webpages are supported.`,
          422
        );
      }

      const contentLengthHeader = response.headers.get("content-length");
      if (contentLengthHeader) {
        const bytes = Number.parseInt(contentLengthHeader, 10);
        if (!Number.isNaN(bytes) && bytes > MAX_HTML_BYTES * 2) {
          // Still read up to MAX_HTML_BYTES below rather than failing unnecessarily,
          // unless enormously oversized.
        }
      }

      let html: string;
      try {
        html = await readLimitedText(response, MAX_HTML_BYTES);
      } catch {
        if (controller.signal.aborted) {
          throw new ScraperError(
            "TIMEOUT",
            "The webpage took longer than 10 seconds to finish downloading.",
            504
          );
        }
        throw new ScraperError(
          "UNREACHABLE",
          "Failed to read the webpage response.",
          502
        );
      }

      return { finalUrl: currentUrl.toString(), html };
    }

    throw new ScraperError("UNREACHABLE", "Too many redirects.", 502);
  } finally {
    clearTimeout(timeoutId);
  }
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    return await response.text();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      const remaining = maxBytes - totalBytes;
      if (value.byteLength >= remaining) {
        chunks.push(value.subarray(0, remaining));
        totalBytes += remaining;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      totalBytes += value.byteLength;
    }
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

function normalizeWhitespace(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extracts a clean page title and readable main body text from raw HTML.
 */
export function extractMainContentFromHtml(
  html: string,
  fallbackUrl: string
): { title: string; text: string; truncated: boolean } {
  const $ = cheerio.load(html);

  const rawTitle =
    $("title").first().text() ||
    $('meta[property="og:title"]').attr("content") ||
    $("h1").first().text() ||
    new URL(fallbackUrl).hostname;

  const title = normalizeWhitespace(rawTitle).slice(0, 200) || new URL(fallbackUrl).hostname;

  // Remove non-readable / boilerplate elements
  $(
    "script, style, noscript, iframe, svg, canvas, template, nav, footer, aside, form, button, [aria-hidden='true'], [role='navigation'], [role='banner'], [role='contentinfo']"
  ).remove();

  // Add spaces/newlines after block elements so adjacent blocks do not concatenate words
  $("p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, tr, div, section, article").after(
    "\n"
  );

  // Prefer a single semantic main content container if it contains sufficient text
  let extracted = "";
  for (const selector of ["article", "main", "[role='main']"]) {
    const candidate = $(selector).first();
    if (candidate.length > 0) {
      const candidateText = normalizeWhitespace(candidate.text());
      if (candidateText.length >= MIN_TEXT_CHARS) {
        extracted = candidateText;
        break;
      }
    }
  }

  if (!extracted) {
    const bodyText = normalizeWhitespace($("body").text() || $.root().text());
    extracted = bodyText;
  }

  if (extracted.length < MIN_TEXT_CHARS) {
    throw new ScraperError(
      "TOO_LITTLE_TEXT",
      "Not enough readable text was found on this page. It may have very little content or require JavaScript to render.",
      422
    );
  }

  let truncated = false;
  let finalText = extracted;
  if (finalText.length > MAX_TEXT_CHARS) {
    truncated = true;
    const sliced = finalText.slice(0, MAX_TEXT_CHARS);
    const lastSpace = sliced.lastIndexOf(" ");
    finalText = (lastSpace > MAX_TEXT_CHARS - 200 ? sliced.slice(0, lastSpace) : sliced).trim();
  }

  return { title, text: finalText, truncated };
}

/**
 * Validates, fetches, and extracts readable content from a public webpage URL.
 */
export async function scrapeWebpage(rawUrl: string): Promise<ScrapedPage> {
  const validatedUrl = await validatePublicHttpUrl(rawUrl);
  const { finalUrl, html } = await fetchHtmlWithSafeRedirects(validatedUrl);
  const { title, text, truncated } = extractMainContentFromHtml(html, finalUrl);

  return {
    url: finalUrl,
    title,
    text,
    truncated,
  };
}
