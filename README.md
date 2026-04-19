# FDCDash — AI Subscription Dashboard

Live terminal dashboard for Claude Pro, Cursor Pro, Copilot Pro, and OpenCode Go usage.

## Quick Start

Install the **`fdcdashboard`** package from npm. Global commands remain **`fdcdash`** and **`fdcdashfull`**.

```bash
npm install -g fdcdashboard
fdcdash add
fdcdash
```

Data is stored in `~/.fdcdash/` (sessions, cache, subscriptions). Nothing is written to the install directory.

## Commands

| Command | Description |
|---------|-------------|
| `fdcdash` | Show active subscriptions in compact mode |
| `fdcdashfull` | Show full view with per-model details |
| `fdcdash supported` | List available subscription plugins |
| `fdcdash list` | Show active subscriptions |
| `fdcdash add` | Add a subscription to the dashboard |
| `fdcdash remove <id>` | Remove a subscription |
| `fdcdash login <id>` | Re-authenticate a subscription |
| `fdcdash --service <id>` | Show only one subscription |
| `fdcdash --watch` | Auto-refresh every 10 minutes |

## Options

- `--no-models` — Hide per-model token tables
- `--cached` — Show last scrape without live fetch
- `--watch` — Auto-refresh every 10 minutes
- `--service <id>` — Filter to one subscription

## Adding Subscriptions

```bash
fdcdash add
```

Select a subscription from the catalog. For plugins requiring manual browser login (like OpenCode Go), a Chrome window opens for you to sign in.

## If a session expires

Run:

```bash
fdcdash login <id>
```

For example: `fdcdash login opencode-go`

## Browser Notes

FDCDash auto-detects Chrome, Edge, and Brave (in that order). If none are found it falls back to Playwright's bundled Chromium.

Set `CHROME_PATH` to use a specific browser or a non-standard install location:

```bash
CHROME_PATH="/path/to/chrome" fdcdash login <id>
```

## How It Works

- Plugins live in `plugins/` directory
- Active subscriptions are listed in `subscriptions.json`
- Each plugin owns its own `scrape()`, `render()`, and `paceRows()` methods
- The dashboard loads plugins dynamically and scrapes them in parallel
- Session state is saved in `sessions/`

## Files

```
fdcdash/
├── dashboard.js           # Full dashboard entry point
├── dashboard-compact.js  # Default entry with --no-models
├── add.js                # Add subscription flow
├── remove.js            # Remove subscription flow
├── lib/
│   ├── browser.js      # Shared Playwright helpers
│   ├── login-flow.js    # Login orchestration
│   ├── subscriptions.js
│   └── plugin-catalog.js
├── plugins/             # Subscription plugins
│   ├── claude-pro.js
│   ├── cursor-pro.js
│   ├── copilot-pro.js
│   └── opencode-go.js
├── sessions/            # Browser session state
├── subscriptions.json   # Active plugin list
└── package.json
```