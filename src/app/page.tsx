import { SummarizerForm } from "@/components/SummarizerForm";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-12 sm:px-6">
        <header className="mb-8 text-center">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            AI Web Scraper &amp; Summarizer
          </h1>
          <p className="mt-2.5 text-sm text-zinc-600 sm:text-base dark:text-zinc-400">
            Paste any public webpage URL to extract its readable text and generate a concise 3–5 bullet summary.
          </p>
        </header>

        <SummarizerForm />
      </main>
    </div>
  );
}
