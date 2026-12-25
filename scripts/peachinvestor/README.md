# PeachInvestor SEC data feed

PeachInvestor uses public EDGAR disclosures and keeps most user-facing work in the visitor's browser.

## How updates work

- `.github/workflows/peachinvestor-feed.yml` polls SEC filing feeds every 15 minutes on weekdays.
- `update_feed.py` imports the SEC quarterly Form 13F bulk dataset to build a broad manager-and-holdings index, then supplements it with current EDGAR filing feeds and filing archives. The quarterly SEC dataset is refreshed by the SEC every three months. It does not require an API key or a database.
- The workflow writes static JSON to the `peachinvestor-data` branch. That branch is fetched by the public tool page from `raw.githubusercontent.com`.
- The browser handles search, sorting, watchlists, portfolio comparisons and CSV exports. The watchlist stays in the visitor's local browser storage.
- The data branch is intentionally separate from `main`, so routine data refreshes do not trigger the normal TeamPeach application deployment.

## SEC access

The collector sends a descriptive User-Agent with a contact address and pauses between requests. It retries temporary SEC responses and processes a bounded number of filing documents per scheduled run.

The quarterly bulk dataset supplies searchable Form 13F institutional managers and their original quarter-end holdings. Recent Form 13F-HR/A amendments, Form 4 insider filings and Schedule 13D/13G ownership disclosures are supplemented through the current EDGAR feed. Each portfolio is saved as per-filing JSON.

## Interpret the data carefully

- A filing timestamp is not the underlying trade timestamp.
- Form 13F reports a historical quarter-end snapshot and generally may be filed up to 45 days after quarter-end.
- Form 4 is filed after a covered insider transaction; it is not a private real-time transaction stream.
- Form 13D/13G activity links to the source filing. The original filing remains authoritative.
- A position difference between two 13F reports is a reported holding change, not proof of a particular buy, sell or current position.
- 13F data does not show every asset or short position held by a manager.

Every user-facing record should preserve its report period, filing date and original SEC filing link. The current SEC 2026 quarterly information-table values are already dollar amounts; do not multiply those values by 1,000. The importer records the value unit version and reprocesses the same quarterly ZIP when that parsing rule changes. Do not market this tool as showing private or live trades.

## Repository visibility

The browser needs a public JSON endpoint. While the TeamPeach repository is public, the `peachinvestor-data` branch can serve that role. Before changing TeamPeach to private, move this public feed to a separate public data repository or another public static host and update `FEED_BASE` in `public/js/peachinvestor.js`. A private GitHub repository cannot serve these raw files anonymously.

## No application backend

PeachInvestor does not call TeamPeach API routes, Render background jobs, Cloudflare Workers, Cloudflare D1 or Supabase. The existing website host only serves the static page and browser JavaScript. GitHub Actions performs the small scheduled SEC collection.
