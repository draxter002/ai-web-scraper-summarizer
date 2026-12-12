# AI Web Scraper & Summarizer

A simple, full-stack Next.js application that fetches a public webpage, extracts its readable HTML text, and generates a concise 3–5 bullet summary using Google's `gemini-3.8-flash` model via the official `@google/genai` SDK.

## Live Demo

- **Live App:** https://task-ochre-psi.vercel.app
- **GitHub Repository:** https://github.com/draxter002/ai-web-scraper-summarizer

## Features

- **Clean, mobile-friendly UI:** Paste any public webpage URL, click **Summarize**, and view the page title and bulleted summary with a `"Loading..."` state while processing.
- **Server-side HTML scraping:** Uses native `fetch` + `cheerio` to extract the page title and main readable text while removing scripts, styles, navigation, and footers.
- **AI summarization:** Uses Google Gemini (`gemini-3.8-flash`) with prompt-injection boundaries (`<webpage_content>` tags + system instruction) so page text is treated strictly as content to summarize.
- **Safety & SSRF protection:**
  - Accepts only `http://` and `https://` URLs.
  - Blocks `localhost`, `.local`/`.internal` hostnames, and private/loopback/link-local IP addresses (including DNS resolution checks and manual validation on every redirect hop).
  - Enforces a 10-second total fetch timeout.
  - Caps extracted text sent to Gemini at 15,000 characters.
  - Keeps `GEMINI_API_KEY` strictly on the server.
- **Clear error messages:** Handles invalid URLs, blocked internal addresses, unreachable/404 pages, non-HTML files (such as PDFs), minimal-text / JavaScript-only pages, timeouts, and Gemini rate-limit/quota errors.

## Tech Stack

- **Framework:** Next.js 16 (App Router, TypeScript)
- **Styling:** Tailwind CSS
- **Backend:** Next.js Route Handler (`POST /api/summarize`)
- **Scraping:** `fetch` + `cheerio`
- **AI:** Google Gemini API (`gemini-3.8-flash` via `@google/genai`)
- **Deployment:** Vercel

## Prerequisites

- [Node.js](https://nodejs.org/) 20 or newer (tested on Node.js 22)
- `npm`
- A free Google Gemini API key

## Installation

1. Clone the repository and move into the project directory:

   ```bash
   git clone https://github.com/draxter002/ai-web-scraper-summarizer.git
   cd ai-web-scraper-summarizer
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

## How to Get a Free Gemini API Key

1. Open [Google AI Studio](https://aistudio.google.com/apikey).
2. Sign in with your Google account.
3. Click **Create API key** and copy the generated free-tier key.

## Environment Configuration (`.env.local`)

1. Create a file named `.env.local` in the **project root directory** (the same folder as `package.json` and `.env.example`):

   ```text
   <project-root>/.env.local
   ```

2. Add the following line with your real Gemini API key:

   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   ```

> **Security note:** `.env.local` is listed in `.gitignore` and must never be committed or exposed on the client. `.env.example` contains only the variable name as a template.

## Running Locally (Frontend + Backend)

Because both the React frontend and the Next.js API route (`POST /api/summarize`) live in the same Next.js app, **one single command starts both the frontend and backend together** at `http://localhost:3000`:

```bash
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000) in your browser.

To run the production build locally instead:

```bash
npm run build
npm start
```

To run the unit tests and linter:

```bash
npx tsx --test tests/scraper.test.ts
npm run lint
```

## API Reference

### `POST /api/summarize`

**Request Body (`application/json`):**

```json
{
  "url": "https://en.wikipedia.org/wiki/Web_scraping"
}
```

**Success Response (`200 OK`):**

```json
{
  "url": "https://en.wikipedia.org/wiki/Web_scraping",
  "title": "Web scraping - Wikipedia",
  "summary": [
    "Web scraping is the automated or manual extraction of data from websites...",
    "Common use cases include price comparison, contact gathering, and market research...",
    "Scraping techniques range from HTML/DOM parsing to browser automation...",
    "Legal challenges in the United States often involve copyright and CFAA claims."
  ],
  "truncated": true
}
```

**Error Response (`400`, `422`, `429`, `500`, `502`, `504`):**

```json
{
  "error": "This link points to non-HTML content (application/pdf). Only standard HTML webpages are supported.",
  "code": "NON_HTML"
}
```

Error codes:
- `INVALID_REQUEST` / `INVALID_URL` (`400`) — Malformed JSON, empty input, or non-`http(s)` URL
- `BLOCKED_URL` (`400`) — `localhost` or private/internal IP address (including via DNS or redirects)
- `UNREACHABLE` (`422` / `502`) — DNS failure, network failure, too many redirects, or HTTP 4xx/5xx page error
- `NON_HTML` (`422`) — URL returned a non-HTML `Content-Type` (e.g., `application/pdf`)
- `TOO_LITTLE_TEXT` (`422`) — Fewer than 100 characters of readable text extracted
- `TIMEOUT` (`504`) — Webpage fetch exceeded 10 seconds
- `AI_RATE_LIMIT` (`429`) — Gemini API free-tier quota or rate limit exceeded
- `MISSING_API_KEY` (`500`) / `AI_AUTH_ERROR` / `AI_ERROR` / `AI_EMPTY_RESPONSE` (`502`) — Gemini configuration or generation error

## Known Limitations

- **No JavaScript rendering:** Uses plain `fetch` + `cheerio`, so client-side SPAs that require a browser to render text will return `TOO_LITTLE_TEXT`.
- **No bot-protection bypassing or login support:** Sites behind Cloudflare challenges, CAPTCHAs, paywalls, or authentication walls cannot be scraped.
- **15,000-character limit:** Long pages are truncated after 15,000 extracted characters before being sent to Gemini (`truncated: true`).
- **10-second fetch timeout:** Very slow pages time out after 10 seconds.
- **HTML only:** PDFs, images, JSON endpoints, and other non-HTML content are rejected.
