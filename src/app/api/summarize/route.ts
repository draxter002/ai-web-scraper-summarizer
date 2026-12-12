import { NextResponse } from "next/server";
import { ScraperError, scrapeWebpage } from "@/lib/scraper";
import { SummarizerError, summarizePageContent } from "@/lib/summarizer";

export const runtime = "nodejs";
export const maxDuration = 30;

interface SummarizeRequestBody {
  url?: unknown;
}

export async function POST(request: Request) {
  let body: SummarizeRequestBody;
  try {
    body = (await request.json()) as SummarizeRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body.", code: "INVALID_REQUEST" },
      { status: 400 }
    );
  }

  if (typeof body?.url !== "string" || !body.url.trim()) {
    return NextResponse.json(
      { error: "Please enter a webpage URL.", code: "INVALID_URL" },
      { status: 400 }
    );
  }

  try {
    const scraped = await scrapeWebpage(body.url);
    const summary = await summarizePageContent(scraped.title, scraped.text);

    return NextResponse.json({
      url: scraped.url,
      title: scraped.title,
      summary,
      truncated: scraped.truncated,
    });
  } catch (err) {
    if (err instanceof ScraperError || err instanceof SummarizerError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    return NextResponse.json(
      { error: "An unexpected server error occurred.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
