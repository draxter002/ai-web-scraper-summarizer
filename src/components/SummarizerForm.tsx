"use client";

import { FormEvent, useState } from "react";

interface SummarizeSuccessResponse {
  url: string;
  title: string;
  summary: string[];
  truncated?: boolean;
}

interface SummarizeErrorResponse {
  error?: string;
}

export function SummarizerForm() {
  const [url, setUrl] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SummarizeSuccessResponse | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmed = url.trim();
    if (!trimmed) {
      setError("Please enter a webpage URL.");
      setResult(null);
      return;
    }

    setIsLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch("/api/summarize", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ url: trimmed }),
      });

      const data = (await response.json().catch(() => null)) as
        | (SummarizeSuccessResponse & SummarizeErrorResponse)
        | null;

      if (!response.ok) {
        setError(
          data?.error ??
            `Request failed with status ${response.status}. Please try again.`
        );
        return;
      }

      if (!data || !Array.isArray(data.summary) || data.summary.length === 0) {
        setError("Received an unexpected response from the server.");
        return;
      }

      setResult(data);
    } catch {
      setError("Network error while contacting the server. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="w-full space-y-6">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-6 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <label
          htmlFor="url-input"
          className="mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300"
        >
          Webpage URL
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            id="url-input"
            name="url"
            type="text"
            inputMode="url"
            autoComplete="url"
            placeholder="https://en.wikipedia.org/wiki/Web_scraping"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={isLoading}
            className="w-full flex-1 rounded-xl border border-zinc-300 bg-white px-4 py-3 text-base text-zinc-900 placeholder-zinc-400 transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500"
          />
          <button
            type="submit"
            disabled={isLoading}
            className="inline-flex min-w-[140px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-base font-medium text-white transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-600/40 disabled:cursor-not-allowed disabled:bg-blue-400 dark:disabled:bg-blue-800"
          >
            {isLoading ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                />
                Loading...
              </>
            ) : (
              "Summarize"
            )}
          </button>
        </div>
        <p className="mt-2.5 text-xs text-zinc-500 dark:text-zinc-400">
          Supports public http/https HTML pages (no login-walled or JavaScript-only pages).
        </p>
      </form>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:p-5 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <p className="font-semibold">Unable to summarize page</p>
          <p className="mt-1 leading-relaxed">{error}</p>
        </div>
      )}

      {result && (
        <section
          aria-live="polite"
          className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-6 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="border-b border-zinc-100 pb-4 dark:border-zinc-800">
            <h2 className="text-xl font-semibold leading-snug text-zinc-900 dark:text-zinc-100">
              {result.title}
            </h2>
            <a
              href={result.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1.5 inline-block max-w-full truncate text-xs text-blue-600 hover:underline dark:text-blue-400"
            >
              {result.url}
            </a>
          </div>

          <div className="mt-4">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Summary
            </h3>
            <ul className="space-y-2.5 text-sm leading-relaxed text-zinc-700 sm:text-base dark:text-zinc-300">
              {result.summary.map((point, index) => (
                <li key={index} className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600 dark:bg-blue-400"
                  />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          {result.truncated && (
            <p className="mt-4 border-t border-zinc-100 pt-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              Long page detected: summary is based on the first 15,000 extracted characters.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
