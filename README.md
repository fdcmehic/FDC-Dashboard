# FDCDash — AI Subscription Dashboard

[![npm version](https://img.shields.io/npm/v/fdcdashboard.svg)](https://www.npmjs.com/package/fdcdashboard)

Live terminal dashboard for Claude Pro, Cursor Pro, Copilot Pro, Codex Plus, and OpenCode Go usage.

**Package:** [`fdcdashboard`](https://www.npmjs.com/package/fdcdashboard) on npm · **Source:** [github.com/fdcmehic/FDC-Dashboard](https://github.com/fdcmehic/FDC-Dashboard)

## Requirements

- **Node.js** 18+
- **Chromium** for Playwright — installed automatically on `npm install` via the `postinstall` script (`playwright install chromium`). If that step fails, run `npx playwright install chromium` once.

## Quick Start

Install the **`fdcdashboard`** package from npm. The global command is **`fdcdash`**.

```bash
npm install -g fdcdashboard
fdcdash add
fdcdash
```

Runtime data lives under **`~/.fdcdash/`** (or `%USERPROFILE%\.fdcdash\` on Windows): `sessions/`, `cache.json`, `subscriptions.json`, and login helper state. Nothing is written under the npm global install directory.

## Example (terminal)

`fdcdash` shows **Pace Preview** — usage % vs billing-cycle elapsed for each active subscription (Claude, Codex, Cursor Auto/API, Copilot, OpenCode Go, plus an Overall row).

![Usage Dashboard — Pace Preview](docs/dashboard-compact.png)

## Commands

| Command | Description |
|---------|-------------|
| `fdcdash` | Show Pace Preview for active subscriptions |
| `fdcdash supported` | List available subscription plugins |
| `fdcdash list` | Show active subscriptions |
| `fdcdash add` | Add a subscription to the dashboard |
| `fdcdash remove <id>` | Remove a subscription |
| `fdcdash login <id>` | Re-authenticate a subscription |
| `fdcdash --service <id>` | Show only one subscription |
| `fdcdash --watch` | Auto-refresh every 10 minutes |

## Supported subscriptions

- `claude-pro` - Claude Pro
- `cursor-pro` - Cursor Pro
- `copilot-pro` - Copilot Pro
- `codex-plus` - Codex Plus
- `opencode-go` - OpenCode Go

## Options

- `--cached` — Show last scrape without live fetch
- `--watch` — Auto-refresh every 10 minutes
- `--service <id>` — Filter to one subscription

## Adding Subscriptions

```bash
fdcdash add
```

Select a subscription from the catalog. For plugins requiring manual browser login (like OpenCode Go), a Chrome window opens for you to sign in. Codex Plus uses the Codex usage dashboard at `https://chatgpt.com/codex/settings/usage`.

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

- Plugins ship in the package under `plugins/` (Claude, Cursor, Copilot, Codex Plus, OpenCode Go).
- Active subscriptions are stored in **`~/.fdcdash/subscriptions.json`** (managed via `fdcdash add` / `remove`).
- Each plugin implements `scrape()` and `paceRows()`; the dashboard loads them dynamically and scrapes in parallel.
- Session cookies live under **`~/.fdcdash/sessions/`** (Playwright storage state).

## Uninstall

```bash
npm uninstall -g fdcdashboard
```

You can delete `~/.fdcdash/` manually if you want to remove local data.

## Repository layout (this repo)

```
├── fdcdash.js              # fdcdash CLI entry (subcommands + dashboard)
├── dashboard.js            # Pace Preview dashboard core
├── add.js / remove.js / login.js
├── lib/                    # browser, login-flow, subscriptions, plugin-catalog
├── plugins/                # claude-pro, cursor-pro, copilot-pro, codex-plus, opencode-go
├── scripts/smoke-lifecycle.mjs
└── package.json
```

Clone from GitHub to develop; install from npm for normal use.
