# V2BUILD.md

Architecture and implementation notes for the v2 rewrite.

## Goals

v1 had a hardcoded 3-service structure (Claude Pro, Cursor Pro, Copilot Pro).
v2 replaces this with a plugin system driven by a `subscriptions.json` config file,
so services can be added without touching core dashboard code.

Key changes from v1:
- `scraper.js` split into self-contained plugin modules in `plugins/`
- Shared browser logic extracted to `lib/browser.js`
- `subscriptions.json` declares which plugins are active
- `fdcdash add` wizard replaces the old monolithic `login.js` flow
- `fdcdash login` re-logins one or all active subscriptions
- `dashboard.js` and `server.js` render dynamically from whatever is in `subscriptions.json`
- Pace Preview driven by `plugin.cycle(data)` instead of hardcoded service logic
- `.gitignore`, `cache.example.json`, and `package.json` fixes for public release

## Project state

- Runtime: Node.js with ESM (`"type": "module"`)
- Requires Node.js 18 or later (top-level `await`)
- No compile step, no bundler, no test suite, no lint script

## File structure

```text
usage dash/
  BUILD.md
  V2BUILD.md
  README.md
  package.json
  package-lock.json
  .gitignore               ← NEW
  subscriptions.json       ← NEW — committed, user-edited via `fdcdash add`
  cache.example.json       ← NEW — zeroed example, replaces committed cache.json

  add.js                   ← NEW — fdcdash add wizard
  login.js                 ← reworked — fdcdash login [id]
  dashboard.js             ← updated — dynamic plugin loop
  dashboard-compact.js     ← unchanged shim
  server.js                ← updated — dynamic plugin loop

  lib/
    browser.js             ← NEW — shared withPage() helper (extracted from scraper.js)

  plugins/
    claude-pro.js          ← extracted from scraper.js
    claude-api.js          ← NEW
    cursor-pro.js          ← extracted from scraper.js
    copilot-pro.js         ← extracted from scraper.js

  sessions/                ← GITIGNORED — one file per plugin id
    claude-pro.json
    claude-api.json
    cursor-pro.json
    copilot-pro.json

  cache.json               ← GITIGNORED — runtime only
```

## `subscriptions.json`

A committed JSON array of active plugin ids. Edited by `fdcdash add` or manually.

```json
["claude-pro", "cursor-pro", "copilot-pro"]
```

Order determines display order in the dashboard. Each id must match the `id`
field exported by a plugin in `plugins/`.

## Plugin interface

Each file in `plugins/` exports a default object conforming to:

```js
export default {
  // Unique identifier. Must match the filename and the sessions/ file name.
  id: 'claude-pro',

  // Display name shown in the dashboard header and `fdcdash add` list.
  name: 'Claude Pro',

  // URL opened by `fdcdash add` / `fdcdash login` for this subscription.
  loginUrl: 'https://claude.ai',

  // Scrapes the live site and returns a standardized data object (see below).
  // Receives a Playwright page and an ensureAuth() helper from lib/browser.js.
  async scrape(page, ensureAuth) { ... },

  // Returns cycle timing info used by the Pace Preview section.
  // Receives the object returned by scrape().
  // Returns null if this plugin has no time-based billing cycle.
  cycle(data) {
    return {
      // Each key becomes one row in Pace Preview.
      // label: row label
      // endMin: minutes until reset (0 = unknown, falls back to elapsed 0%)
      // durationMin: total cycle length in minutes
      // resetStr: optional human-readable reset string for display
      session: { label: 'Claude S', endMin: data.session_resets_min, durationMin: 300 },
      weekly:  { label: 'Claude W', endMin: data.weekly_resets_min,  durationMin: 10080,
                 resetStr: data.weekly_resets_str },
    };
  },
}
```

## Standardized scrape output

All plugins return an object with this shape. Fields not relevant to a plugin
are simply omitted — the renderer checks for their presence before using them.

```js
{
  // Required: drives the progress bar rows in the dashboard.
  // pct is always 0–100. For spend-based plugins (claude-api), pct is
  // spend as a percentage of the user's configured budget limit.
  bars: [
    { id: 'session', label: 'Session', pct: 0,  note: 'starts when a message is sent' },
    { id: 'weekly',  label: 'Weekly',  pct: 17, note: 'resets Thu 9:00 PM' },
  ],

  // Optional: per-model breakdown table.
  models: [
    { type: 'group', name: 'API',     tokens: '36.1M tokens', usage: '39%' },
    { type: 'model', name: 'gpt-5.4', tokens: '18.0M tokens', usage: '19.4%' },
  ],

  // Plugin-specific flat fields consumed by cycle() — not rendered directly.
  session_resets_min: 0,
  weekly_resets_min: 0,
  weekly_resets_str: 'Thu 9:00 PM',
}
```

## Supported plugins

### `claude-pro`
- **Login URL:** `https://claude.ai`
- **Scrape page:** `claude.ai/settings/usage`
- **Bars:** Session (5-hour window), Weekly (7-day window)
- **Cycle:** session (5h) + weekly (7d)
- **Notes:** `session_pct`/`weekly_pct` initialised as `null` to prevent the
  text-scan fallback from overwriting a legitimate 0% progressbar value.
  When session is 0% with no reset timer, note reads `starts when a message is sent`.

### `claude-api`
- **Login URL:** `https://console.anthropic.com`
- **Scrape page:** `console.anthropic.com/settings/billing`
- **Bars:** Monthly spend as `$X.XX` raw value; displayed as a percentage of a
  user-configured budget limit stored in `subscriptions.json`:
  ```json
  [{ "id": "claude-api", "budgetUsd": 50 }]
  ```
  If no `budgetUsd` is set, the bar is omitted and only the raw spend is shown.
- **Cycle:** monthly billing period only; `cycle()` returns a single `monthly` row
  if a billing period start/end can be determined from the page, otherwise `null`
- **Notes:** No session or weekly limits. `fdcdash add` prompts for an optional
  monthly budget during setup and stores it in `subscriptions.json`.

### `cursor-pro`
- **Login URL:** `https://www.cursor.com`
- **Scrape pages:** `cursor.com/dashboard/spending` (quotas) + `cursor.com/dashboard/billing` (models)
- **Bars:** Total, Auto+Composer, API quota
- **Cycle:** monthly from `resets_date`
- **Notes:** Two-step scraper. Empty model map after first parse triggers a 2s
  retry. Model token amounts parsed with K/M/B suffix support.

### `copilot-pro`
- **Login URL:** `https://github.com`
- **Scrape page:** `github.com/settings/billing/premium_requests_usage`
- **Bars:** Requests (included used / total)
- **Cycle:** monthly from `billing_period` / `resets_date`



## Future plugins

These plugins are not included in v2. Each is structurally identical to its
base plan — same scrape pages, same parser logic, different id/name and higher
quotas. Add the plugin file as a copy of the base when a contributor with that
plan verifies the scraper output.

| Future id          | Base to copy       | Plan                         |
|--------------------|--------------------|------------------------------|
| `claude-max`       | `claude-pro.js`    | Claude Max ($100–200/mo)     |
| `cursor-pro-plus`  | `cursor-pro.js`    | Cursor Pro+ (higher limits)  |
| `copilot-pro-plus` | `copilot-pro.js`   | Copilot Pro+ ($19/mo)        |

## `subscriptions.json` — extended format

Simple form (no per-subscription config needed):
```json
["claude-pro", "cursor-pro", "copilot-pro"]
```

Extended form (when a subscription needs extra config, e.g. a budget limit):
```json
[
  "claude-pro",
  { "id": "claude-api", "budgetUsd": 50 },
  "cursor-pro",
  "copilot-pro"
]
```

Both forms can be mixed in the same array. `fdcdash add` writes the extended
form only when extra config is provided; otherwise writes the plain id string.

## `fdcdash add`

Entry point: `add.js`, exposed as a bin command.

Flow:
1. Reads `subscriptions.json` to determine what is already active.
2. Displays the list of available plugins, excluding already-active ids.
3. User selects a plugin.
4. If the plugin supports extra config (e.g. `claude-api` budget), prompts for it.
5. Browser opens to `plugin.loginUrl`.
6. User logs in and presses Enter.
7. Session saved to `sessions/<id>.json`.
8. Entry appended to `subscriptions.json`.

```bash
fdcdash add
```

To replace an existing subscription's session (re-login without re-adding),
use `fdcdash login`.

## `fdcdash login`

Entry point: `login.js`, reworked from v1.

```bash
fdcdash login              # re-login all active subscriptions in order
fdcdash login claude-pro   # re-login one specific subscription
```

Reads `subscriptions.json`, finds matching plugins, opens a browser session for each.

## Bin commands

| Command          | Entry point            | Description                                  |
|------------------|------------------------|----------------------------------------------|
| `fdcdash`        | `dashboard-compact.js` | Compact view — no model tables               |
| `fdcdashfull`    | `dashboard.js`         | Full view — includes per-model tables        |
| `fdcdashweb`     | `server.js`            | Local web dashboard at http://localhost:3000  |
| `fdcdash add`    | `add.js`               | Add a new subscription interactively         |
| `fdcdash login`  | `login.js`             | Re-login one or all active subscriptions     |

## Setup

Fresh install:

```bash
npm install
npx playwright install chromium
npm link
```

Add your first subscription:

```bash
fdcdash add
```

Repeat `fdcdash add` for each subscription you want to track.

## Migration from v1

1. Rename session files:
   - `sessions/claude.json`  → `sessions/claude-pro.json`
   - `sessions/cursor.json`  → `sessions/cursor-pro.json`
   - `sessions/copilot.json` → `sessions/copilot-pro.json`
2. Create `subscriptions.json`:
   ```json
   ["claude-pro", "cursor-pro", "copilot-pro"]
   ```
3. If `cache.json` was ever committed, remove it from git history before making
   the repo public — it contains personal usage and billing data.

## CLI flags

| Flag               | Effect                                                        |
|--------------------|---------------------------------------------------------------|
| `--service <id>`   | Scrape and display only one subscription by plugin id         |
| `--cached`         | Skip scraping; render from existing `cache.json`              |
| `--watch`          | Auto-refresh loop without interactive keypress handling       |
| `--no-models`      | Suppress per-model tables (implied by `fdcdash`)              |

`--service` accepts plugin ids (`claude-pro`, `cursor-pro`, `copilot-pro`,
`claude-api`). The v1 short names (`claude`, `cursor`, `copilot`) are not supported.

## Runtime behavior

- Auto-refresh interval: 10 minutes
- Interactive mode: `r` to refresh immediately, `q` to quit
- On each scrape, `cache.json` is overwritten; stale cache is shown on startup
  while the fresh scrape runs in the background
- All active subscriptions scraped in parallel via `Promise.allSettled`

## Pace Preview

Driven by each plugin's `cycle(data)` return value rather than hardcoded service logic.

- Each key in the returned object produces one row, labelled by `cycle.label`
- Rows with `endMin === 0` and no `resetStr` fall back to `elapsed = 0%`
- `Overall` row averages all primary cycle rows (session rows excluded)
- Plugins returning `null` from `cycle()` contribute no rows to Pace Preview
- `claude-api` contributes a monthly row only if billing period dates are available

## Web dashboard (`server.js`)

- Zero extra dependencies — Node built-in `http` only
- Serves `cache.json` at `/api/data`
- Renders whatever subscriptions are present in the cache dynamically
- Auto-refreshes every 30s; includes a "refresh now" button
- Always binds to `127.0.0.1` regardless of the `PORT` env var

## Security

`sessions/` contains live browser auth cookies for each logged-in subscription.
`cache.json` contains personal usage data. Both are excluded by `.gitignore`.
Neither should ever be committed or shared.

`cache.example.json` is committed in their place as a zeroed schema reference.

All service UIs must be set to **English** — the scrapers rely on English
text patterns (`"Resets on"`, `"Included Usage"`, `"tokens"`, etc.). The browser
locale is forced to `en-US` in `lib/browser.js`.

## Environment notes

- `CHROME_PATH` overrides the Chrome executable for all browser launches
- On Windows, `lib/browser.js` checks the default Chrome install path before
  falling back to Playwright's `channel: 'chrome'`
- All scrapers use `playwright-extra` with `puppeteer-extra-plugin-stealth`

## Out of scope for v2

- Claude Max, Cursor Pro+, Copilot Pro+ (see Future plugins section)
- Arbitrary/custom service plugins defined by the user in config
- Generic plugin-defined renderers (render logic stays in `dashboard.js` / `server.js`)
- Automated tests
- CI configuration
