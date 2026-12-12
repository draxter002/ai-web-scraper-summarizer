import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractMainContentFromHtml,
  MAX_TEXT_CHARS,
  ScraperError,
  validatePublicHttpUrl,
} from "../src/lib/scraper";

describe("validatePublicHttpUrl", () => {
  it("accepts public https and http URLs", async () => {
    const url = await validatePublicHttpUrl("https://example.com/article");
    assert.equal(url.hostname, "example.com");
  });

  it("rejects empty and malformed URLs", async () => {
    await assert.rejects(() => validatePublicHttpUrl(""), (err: unknown) => {
      assert.ok(err instanceof ScraperError);
      assert.equal(err.code, "INVALID_URL");
      return true;
    });

    await assert.rejects(() => validatePublicHttpUrl("not-a-url"), (err: unknown) => {
      assert.ok(err instanceof ScraperError);
      assert.equal(err.code, "INVALID_URL");
      return true;
    });
  });

  it("rejects non-http(s) protocols", async () => {
    for (const bad of ["ftp://example.com/file", "file:///etc/passwd", "javascript:alert(1)"]) {
      await assert.rejects(() => validatePublicHttpUrl(bad), (err: unknown) => {
        assert.ok(err instanceof ScraperError);
        assert.equal(err.code, "INVALID_URL");
        return true;
      });
    }
  });

  it("blocks localhost and private/internal IP addresses", async () => {
    const blocked = [
      "http://localhost:3000",
      "http://sub.localhost/test",
      "http://127.0.0.1:8080",
      "http://10.0.0.1",
      "http://172.16.0.1",
      "http://192.168.1.1",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]:3000",
      "http://metadata.google.internal",
    ];

    for (const target of blocked) {
      await assert.rejects(() => validatePublicHttpUrl(target), (err: unknown) => {
        assert.ok(err instanceof ScraperError);
        assert.equal(err.code, "BLOCKED_URL");
        return true;
      });
    }
  });
});

describe("extractMainContentFromHtml", () => {
  it("extracts title and main article text while stripping nav/script/style", () => {
    const html = `
      <html>
        <head><title>Sample Article</title><style>body { color: red; }</style></head>
        <body>
          <nav>Home | About | Contact</nav>
          <main>
            <article>
              <h1>Understanding Web Scraping</h1>
              <p>Web scraping is the automated extraction of structured or readable text from public HTML webpages.</p>
              <p>Clean extraction ignores scripts, styles, navigation menus, and footers so summaries stay accurate.</p>
            </article>
          </main>
          <script>console.log("ignore me");</script>
          <footer>Copyright 2026</footer>
        </body>
      </html>
    `;

    const result = extractMainContentFromHtml(html, "https://example.com/post");
    assert.equal(result.title, "Sample Article");
    assert.equal(result.truncated, false);
    assert.ok(result.text.includes("Understanding Web Scraping"));
    assert.ok(!result.text.includes("Home | About | Contact"));
    assert.ok(!result.text.includes("ignore me"));
    assert.ok(!result.text.includes("Copyright 2026"));
  });

  it("rejects JavaScript-only / minimal-text HTML shells", () => {
    const spaShell = `
      <html>
        <head><title>SPA App</title></head>
        <body>
          <div id="root"></div>
          <noscript>You need to enable JavaScript to run this app.</noscript>
          <script src="/bundle.js"></script>
        </body>
      </html>
    `;

    assert.throws(
      () => extractMainContentFromHtml(spaShell, "https://example.com"),
      (err: unknown) => {
        assert.ok(err instanceof ScraperError);
        assert.equal(err.code, "TOO_LITTLE_TEXT");
        return true;
      }
    );
  });

  it("caps extracted text at 15,000 characters", () => {
    const longParagraph = "word ".repeat(5000); // 25,000 chars
    const html = `<html><head><title>Long Page</title></head><body><main><p>${longParagraph}</p></main></body></html>`;

    const result = extractMainContentFromHtml(html, "https://example.com/long");
    assert.equal(result.truncated, true);
    assert.ok(result.text.length <= MAX_TEXT_CHARS);
    assert.ok(result.text.length > MAX_TEXT_CHARS - 200);
  });
});
