# BUILD.md

Current build and run notes for this repository.

## Project state

This is a small Node.js CLI app, not a bundled web app.

- Runtime: Node.js with ESM (`"type": "module"`)
- Main entry points: `dashboard.js`, `dashboard-compact.js`, `server.js`
- Support files: `login.js`, `scraper.js`
- Package bins: `fdcdash`, `fdcdashfull`, `fdcdashweb`
- Persistent local data:
  - `sessions/` for Playwright storage state
  - `cache.json` for the last scraped dashboard snapshot

There is currently:

- No compile step
- No bundler
- No test suite
- No lint script

## Top-level files

```text
usage dash/
  BUILD.md
  README.md
  package.json
  package-lock.json
  dashboard.js
  dashboard-compact.js
  server.js
  login.js
  scraper.js
  cache.json
  sessions/
```

## Package scripts

Defined in `package.json`:

```bash
npm run login
npm start
```

They expand to:

```bash
node login.js
node dashboard.js
```

## Bin commands

The package exposes three global commands after `npm link`:

| Command      | Entry point          | Description                                  |
|--------------|----------------------|----------------------------------------------|
| `fdcdash`    | `dashboard-compact.js` | Compact view — no model tables             |
| `fdcdashfull`| `dashboard.js`         | Full view — includes per-model tables      |
| `fdcdashweb` | `server.js`            | Local web dashboard at http://localhost:3000 |

`dashboard-compact.js` is a thin shim that injects `--no-models` and delegates to `dashboard.js`.

## Setup

Fresh install:

```bash
npm install
npx playwright install chromium
npm link
```

Interactive login setup:

```bash
npm run login
```

This opens Chrome, walks through Claude, Cursor, and GitHub login, and writes session state into `sessions/`.

## Run commands

Full terminal dashboard (with model tables):

```bash
fdcdashfull
fdcdashfull --service cursor
fdcdashfull --service claude
fdcdashfull --service copilot
fdcdashfull --cached
```

Compact terminal dashboard (no model tables):

```bash
fdcdash
fdcdash --service cursor
fdcdash --cached
```

Local web dashboard (reads `cache.json`, serves at http://localhost:3000):

```bash
fdcdashweb
```

## CLI flags

| Flag                  | Effect                                                    |
|-----------------------|-----------------------------------------------------------|
| `--service <name>`    | Scrape and display only one service (claude/cursor/copilot) |
| `--cached`            | Skip scraping; render from existing `cache.json`          |
| `--watch`             | Auto-refresh loop without interactive keypress handling   |
| `--no-models`         | Suppress per-model tables (implied by `fdcdash`)          |

## Runtime behavior

- Auto-refresh interval: 10 minutes
- Interactive mode supports `r` to refresh immediately, `q` to quit
- `--watch` renders the dashboard but skips keyboard-driven interaction
- On each scrape, `cache.json` is overwritten; on startup, stale cache is shown while the fresh scrape runs in the background

## Scraper summary

`scraper.js` exports `scrapeClaude`, `scrapeCursor`, and `scrapeCopilot`. All three run in parallel via `Promise.allSettled`.

### Claude (`scrapeClaude`)
- Page: `claude.ai/settings/usage`
- Extracts: session % and reset time, weekly % and reset time
- Wait strategy: `waitForSelector('[role="progressbar"]')` + 1s settle
- `session_pct` and `weekly_pct` initialise as `null`; the ARIA progressbar scan sets them (0 is a valid value); the text-scan fallback only fires when they are still `null` after the progressbar pass, preventing the weekly value from overwriting a legitimate 0% session
- When `session_pct` is 0 and no reset countdown is available, the Session row displays `starts when a message is sent` instead of `resets in —`

### Cursor (`scrapeCursor`)
- **Step 1** — `cursor.com/dashboard/spending`: quota percentages and reset date
  - Wait strategy: `waitForFunction` for `"Resets on"` in body text, 20s cap + 500ms settle
- **Step 2** — `cursor.com/dashboard/billing`: per-model token breakdown
  - Wait strategy: `waitForFunction` for both `"Included Usage"` and `"tokens"` in body text (ensures data rows are loaded, not just the heading), 20s cap + 800ms settle
  - If the parse returns an empty map (rows not ready), waits an additional 2s and retries once
  - Table is anchored by consecutive text nodes `"Item"` / `"Tokens"` / `"Usage"`; each row is 5 nodes; stops at `"On-Demand Usage"`
  - Token amounts parsed with K/M/B suffix support (English locale)
  - Models grouped into **API** and **Auto + Composer**; group totals skipped

### Copilot (`scrapeCopilot`)
- Page: `github.com/settings/billing/premium_requests_usage`
- Extracts: included requests used/total, reset date, billing period, per-model breakdown
- Wait strategy: `waitForFunction` for `"Usage for … Price per premium request"` in body text, 20s cap + 1s settle

All scrapers use `playwright-extra` with `puppeteer-extra-plugin-stealth`. Missing or expired sessions fail with explicit `node login.js` guidance.

## Pace Preview

The Pace Preview section compares each service's usage % against how far through its billing cycle the current time is.

- **Claude S** — 5-hour session window derived from `session_resets_min`. When `session_resets_min` is 0 (session not yet started), elapsed defaults to 0% so the row is always shown rather than hidden.
- **Claude W** — 7-day weekly window derived from `weekly_resets_min` or `weekly_resets_str`.
- **Cursor** — monthly window from `resets_date` back one month.
- **Copilot** — billing period window from `billing_period` / `resets_date`.
- **Overall** — average of Claude W, Cursor, and Copilot (Claude S excluded from overall).

## Web dashboard (`server.js`)

- Zero extra dependencies — Node built-in `http` only
- Serves `cache.json` at `/api/data`; all other routes return the embedded HTML
- Client-side JS mirrors the terminal layout (all 3 services + Pace Preview)
- Auto-refreshes every 30s; includes a "refresh now" button
- Listens on `127.0.0.1:3000` (configurable via `PORT` env var)

## Environment notes

- `CHROME_PATH` can override the Chrome executable used by `login.js`
- On Windows, `login.js` first checks `C:/Program Files/Google/Chrome/Application/chrome.exe`
- If that path is unavailable, Playwright falls back to `channel: 'chrome'`

## Verification

What has been verified against the live site:

- Cursor model token numbers match `cursor.com/dashboard/billing` "Included Usage" table
- Cursor quota percentages (Total, Auto+Comp, API) match `cursor.com/dashboard/spending`
- Copilot model table matches `github.com/settings/billing/premium_requests_usage`
- All three scrapers run in parallel without interfering with each other

What is not present:

- Automated tests
- A production build command
- CI-specific build instructions
