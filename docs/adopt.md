# ADOPT.md — Mid-Project Discovery & Migration

> **Purpose:** This is the kickstart.md equivalent for projects that already exist. You have code, maybe users, probably decisions scattered across commit messages and Slack threads and your own head. This document excavates what IS — not what you wish it were — and produces a clear enough picture to generate a build.md for the road ahead.
>
> **The cardinal rule:** Document reality first, improve later. The temptation is to "fix" things as you document them. Resist. Capture the actual state of the project honestly, including the ugly parts. You need an accurate map before you can plan a better route.
>
> **Recommended workflow:** Open a conversation with Sonnet. Paste in your codebase structure, your README, your existing docs (if any), and walk through this document together. Sonnet is particularly good at helping you articulate things you've been doing on instinct. For the audit sections (§4, §5), consider feeding your actual code to Opus for a deeper analysis.
>
> **When to use this vs. kickstart.md:** If you have a running codebase, deployed service, established repo, or even a half-built prototype that has accumulated real decisions — use this. If the project is still entirely in your head, use kickstart.md.

---

## 1. PROJECT IDENTITY

### 1.1 What Is This?
_Describe the project as it exists today, not as you once imagined it. One paragraph._

> FDCDash is a small Node.js CLI tool that scrapes real-time usage and billing data from AI coding subscriptions — Claude Pro, Cursor Pro, and GitHub Copilot Pro — and renders it in a terminal dashboard or a local web view. It runs entirely on the user's machine: Playwright opens headless browser sessions authenticated via saved storage state, scrapes each service's usage pages in parallel, and writes the result to a local `cache.json`. Three bin commands cover the main modes: a compact terminal view (`fdcdash`), a full view with per-model token tables (`fdcdashfull`), and a local web dashboard at `localhost:3000` (`fdcdashweb`). The project is currently mid-migration from v1 (a hardcoded 3-service monolith) to v2 (a plugin system driven by `subscriptions.json` that lets services be added without touching core dashboard code).

### 1.2 One-Liner
_If you had to explain this to someone in an elevator, right now, what would you say?_

> A local CLI that shows how much of your Claude, Cursor, and Copilot quotas you've burned — scraped live from each service's own usage page and displayed in one place.

### 1.3 How Did We Get Here?
_Brief origin story. When did this start? What was the original vision? How has it drifted?_

> Built as a personal productivity tool to stop tab-switching between three different usage dashboards. v1 was written fast: a monolithic `scraper.js` with hardcoded functions for each service, a single `dashboard.js` with three static render blocks, and a `login.js` that logs into all three services unconditionally. It worked well enough to use daily, but the hardcoded structure means adding any new service (Claude API, Claude Max, Copilot Pro+) requires touching every file. v2 is the planned refactor: each scraper becomes a self-contained plugin in `plugins/`, the dashboard and web server render dynamically from whatever is in `subscriptions.json`, and `fdcdash add` / `fdcdash login` replace the monolithic login flow. The original scope (three fixed services) has expanded to include Claude API billing and a path for future plan tiers.

### 1.4 Current Status — Be Honest

| Aspect | Status |
|--------|--------|
| Overall health | 🟡 Needs work — v1 is functional; v2 refactor is in-progress |
| Codebase quality | 🟡 — Working but not extensible; monolithic scraper, hardcoded service lists |
| Test coverage | ⚫ None |
| Documentation | 🟡 — BUILDOLD.md, V2BUILDOLD.md, and adopt plan exist; no automated docs |
| Deployment pipeline | ⚫ Manual — `npm link` only |
| Monitoring / observability | ⚫ None |
| User count | Internal only — personal tool, not yet publicly released |

---

## 2. USERS & PURPOSE (AS-IS)

### 2.1 Who Actually Uses This?
_Not who you designed it for — who actually uses it today? What do they actually do with it?_

| User Type | What They Do | How Often | Are They Happy? |
|-----------|-------------|-----------|----------------|
| Developer (owner) | Checks remaining quotas across Claude, Cursor, and Copilot before or during coding sessions | Daily / multiple times per day | Yes — core function works reliably |
| _(no other users yet — internal only, not publicly released)_ | | | |

### 2.2 Core Use Cases (Real, Not Aspirational)
_The things people actually do with this product, in order of frequency._

1. **Quick quota check** — run `fdcdash` or `fdcdashfull` to see current usage % across all three services at a glance before starting work
2. **Pace check** — read the Pace Preview section to see if usage is running ahead of or behind the billing cycle, and decide which service to use
3. **Per-model breakdown** — run `fdcdashfull` to see which Cursor or Copilot models are consuming quota, to inform model selection
4. **Cached glance** — run `fdcdash --cached` for an instant view of the last scrape without triggering a new browser session
5. **Web view** — run `fdcdashweb` to browse `localhost:3000` when a persistent auto-refreshing view is more convenient than the terminal

### 2.3 What's Broken or Missing That Users Actually Complain About?

1. **Can't add a new service without touching core code** — the hardcoded 3-service structure in `scraper.js`, `dashboard.js`, `server.js`, and `login.js` means any new subscription (Claude API, Claude Max, Copilot Pro+) requires editing every file; this is the primary driver of the v2 rewrite
2. **`login.js` re-logs into all three services unconditionally** — no way to refresh just one expired session; forces a full multi-service login flow even when only one session has expired
3. **No Claude API billing tracking** — users who pay for Claude API usage have no way to monitor spend vs. budget; not supported in v1 at all
4. **`cache.json` and `sessions/` were not gitignored** — personal usage data and live auth cookies were at risk of being accidentally committed; no `.gitignore` existed in v1

---

## 3. ARCHITECTURE EXCAVATION

_This is the hardest and most valuable section. You're reverse-engineering the architecture that emerged, which may differ significantly from what was originally planned._

### 3.1 System Map — What Actually Exists

_List every running component, service, database, queue, cron job, Lambda function, manual script — everything. If you're unsure whether something is still used, mark it with a ❓._

| Component | What It Does | Technology | Status |
|-----------|-------------|-----------|--------|
| `dashboard.js` | Full terminal dashboard — orchestrates scraping, renders ANSI output, handles interactive/watch mode | Node.js ESM | Running |
| `dashboard-compact.js` | 4-line shim — injects `--no-models` and delegates to `dashboard.js` | Node.js ESM | Running |
| `server.js` | Local web dashboard — serves `cache.json` at `/api/data`, embedded HTML at all other routes | Node.js built-in `http` | Running |
| `scraper.js` | Monolithic headless scraper for Claude, Cursor, Copilot in parallel | `playwright-extra` + stealth | Running |
| `login.js` | Interactive headed-browser login flow; writes session files for all three services | `playwright-extra` | Running |
| `cache.json` | Flat JSON file — last scraped snapshot, read by `server.js` and `--cached` flag | Local file | Running |
| `sessions/` | Playwright storage state (auth cookies) — one file per service | Local files | Running |

### 3.2 Current Tech Stack

| Layer | Technology | Version | Notes / Concerns |
|-------|-----------|---------|-----------------|
| Language | JavaScript (ESM) | Node.js 18+ required | `"type": "module"`, top-level `await` |
| Framework | None | — | No web or CLI framework; plain Node.js throughout |
| Database | None | — | Flat JSON file (`cache.json`) only |
| Auth | Playwright storage state | — | Browser cookies persisted to `sessions/*.json`; no tokens or API keys |
| Hosting | Local machine only | — | `localhost:3000` for web view; terminal for CLI |
| CI/CD | None | — | `npm link` only; no pipeline |
| Monitoring | None | — | No logging, no error tracking |
| Browser automation | `playwright` + `playwright-extra` + `puppeteer-extra-plugin-stealth` | `^1.44.0` / `^4.3.6` / `^2.11.2` | Stealth plugin required to bypass Cloudflare bot protection |

### 3.3 Data — Where Does It Live?

| Data Type | Storage | Size (approx) | Backed Up? | Migration Concerns |
|-----------|---------|---------------|------------|-------------------|
| Last scrape snapshot | `cache.json` — local flat JSON | < 5 KB | No | v1 keyed by short name (`claude`/`cursor`/`copilot`); v2 rekeyed by plugin id (`claude-pro` etc.) — breaking schema change |
| Browser auth cookies | `sessions/*.json` — local Playwright storage state | < 50 KB total | No | v1 filenames (`claude.json`) must be renamed to v2 plugin id names (`claude-pro.json`) before v2 login runs |
| Subscription config | `subscriptions.json` — committed JSON array (v2 only) | < 1 KB | Via git | New in v2; no equivalent in v1 |

### 3.4 External Dependencies

| Dependency | What It Does | How Tightly Coupled? | What Happens If It Dies? |
|-----------|-------------|---------------------|------------------------|
| `claude.ai/settings/usage` | Source of Claude session + weekly usage data | Locked in | No Claude data; error shown, other services unaffected |
| `cursor.com/dashboard/spending` + `/billing` | Source of Cursor quota % and per-model token data | Locked in | No Cursor data; two-step scraper fails as a unit |
| `github.com/settings/billing/premium_requests_usage` | Source of Copilot request usage and model breakdown | Locked in | No Copilot data; error shown, other services unaffected |
| `playwright` (npm) | Headless browser engine — nothing works without it | Locked in | Total failure |
| `playwright-extra` (npm) | Plugin wrapper that enables stealth | Locked in | Falls back gracefully only if replaced with raw `playwright` |
| `puppeteer-extra-plugin-stealth` (npm) | Bypasses Cloudflare / automation detection | Medium | Scrapers likely get bot-blocked without it |
| Chromium (bundled via `npx playwright install chromium`) | Browser binary | Locked in | Total failure; must be reinstalled manually |

### 3.5 Infrastructure Diagram
_Describe the actual infrastructure. What talks to what? Where are the boundaries?_

```
User terminal
     │
     ├── fdcdash / fdcdashfull
     │        │
     │        └── dashboard.js
     │                 │
     │                 ├── reads sessions/*.json  (Playwright auth state)
     │                 │
     │                 └── scraper.js  ──►  Playwright + Stealth (headless Chromium)
     │                                              │
     │                          ┌───────────────────┼──────────────────────┐
     │                          ▼                   ▼                      ▼
     │                   claude.ai            cursor.com             github.com
     │                   /settings/usage      /dashboard/spending    /settings/billing/
     │                                        /dashboard/billing     premium_requests_usage
     │                          │                   │                      │
     │                          └───────────────────┴──────────────────────┘
     │                                              │
     │                                        cache.json  (overwritten on each scrape)
     │                                              │
     │                          renders to terminal (ANSI colors + progress bars)
     │
     ├── fdcdashweb
     │        │
     │        └── server.js  ──►  reads cache.json
     │                 │
     │                 └──  http://localhost:3000  (browser, auto-refreshes every 30s)
     │
     └── fdcdash login / npm run login
              │
              └── login.js  ──►  Playwright (headed Chromium)
                       │
                       └──  writes sessions/*.json
```

---

## 4. CODEBASE AUDIT

_This section benefits enormously from feeding your code to Opus and asking for an honest assessment._

### 4.1 Repository Structure
_Paste or describe the actual directory tree._

```
fdcdash/
├── BUILDOLD.md             — v1 architecture + run notes
├── V2BUILDOLD.md           — v2 plugin rewrite spec
├── README.md
├── adopt.md                — root-level migration plan (v1→v2 phase guide)
├── package.json            — ESM, bin entries, 3 npm deps
├── package-lock.json
├── dashboard.js            — 650 lines — terminal renderer + scrape orchestrator + interactive/watch mode
├── dashboard-compact.js    — 4-line shim — injects --no-models, delegates to dashboard.js
├── server.js               — 515 lines — Node http web server + full embedded HTML/CSS/JS
├── login.js                — 136 lines — headed browser login flow, hardcoded 3-service loop
├── scraper.js              — 497 lines — monolithic headless scrapers (Claude, Cursor, Copilot)
├── cache.json              — runtime only; last scrape snapshot (should be gitignored — is NOT in v1)
├── sessions/               — runtime only; Playwright auth state (should be gitignored — is NOT in v1)
│   ├── claude.json
│   ├── cursor.json
│   └── copilot.json
├── node_modules/
└── docs/
    └── adopt.md            — this file
```

### 4.2 Code Health Assessment

| Area | Assessment | Evidence |
|------|-----------|----------|
| Naming conventions | Consistent | `snake_case` for data fields, `camelCase` for functions, `UPPER_CASE` for module-level constants — uniform throughout |
| File organization | Grew organically | All logic at root level; scraper, renderer, and entry point are separate files but no `lib/` or `utils/`; `server.js` embeds 300+ lines of HTML/CSS/JS as a string |
| Dead code | None | Every exported function and flag is reachable; no commented-out blocks |
| Duplication | Moderate | `getBrowserLaunchOptions` + `createContext` + `DEFAULT_USER_AGENT` duplicated between `login.js` and `scraper.js`; `normalizeData` / empty defaults mirrored in both `dashboard.js` and `server.js` inline JS |
| Error handling | Partial | Scrapers throw meaningful errors with remediation hints; cache reads fail silently (best-effort — intentional); no error boundary around unexpected data shapes in renderer |
| Logging | Ad hoc | `console.log` only; no structured logging; terminal spinner is the only runtime feedback |
| Dependency freshness | Slightly behind | `playwright ^1.44.0` (current ~1.50+); not critical but minor version gap |
| Known security issues | Identified | `cache.json` and `sessions/` not gitignored in v1 — personal usage data and live auth cookies at risk of accidental commit |

### 4.3 Technical Debt Inventory
_List the things you know are wrong, hacky, or fragile. Be ruthless._

| Debt Item | Severity | Why It Happened | Cost to Fix (rough) | Risk of Ignoring |
|-----------|----------|----------------|--------------------|-----------------| 
| Hardcoded service list in 4 files (`dashboard.js`, `server.js`, `login.js`, `scraper.js`) | High | Built fast for exactly 3 services | Days — full v2 plugin rewrite | Blocks adding any new service; every new subscription touches every file |
| No `.gitignore` — `cache.json` and `sessions/` unprotected | High | Oversight | Minutes | Personal usage data and live auth cookies at risk of accidental commit |
| `withPage`, `ensureAuthenticated`, browser launch options duplicated between `scraper.js` and `login.js` | Medium | No shared `lib/` yet | Hours — extract to `lib/browser.js` | Logic will diverge as files are independently modified |
| `normalizeData` / empty defaults duplicated between `dashboard.js` and `server.js` embedded JS | Medium | `server.js` is self-contained by design | Hours — cache schema change in v2 fixes this | Web and terminal views can drift on default field values |
| `login.js` loops all three services unconditionally — no way to re-login just one | Medium | Simple enough not to matter at first | Hours — plugin-driven loop in v2 | Poor UX whenever a single session expires |
| `scraper.js` is 497 lines, 3 unrelated scrapers in one file | Medium | Started as a single file, grew | Days — plugin extraction in v2 | Hard to test or modify one scraper without risking the others |
| `renderDashboard` in `dashboard.js` is a single 165-line function (lines 384–550) | Low | Grew incrementally, still readable | Hours — extract per-service render helpers | Not a blocker yet; limits future testability |

### 4.4 Tests — What Exists?

| Test Type | Exists? | Coverage | Reliable? | Last Updated |
|-----------|---------|----------|-----------|-------------|
| Unit | No | — | — | — |
| Integration | No | — | — | — |
| E2E | No | — | — | — |
| Manual test script | No | — | — | — |

_Verification is entirely manual: run `fdcdashfull` and compare output against the live site._

### 4.5 The Things Only You Know
_Tribal knowledge that isn't written down anywhere. Deploy quirks, "don't touch that file" warnings, sequences that matter, workarounds for bugs you never fixed._

1. **Claude `session_pct` / `weekly_pct` must initialise as `null`, not `0`** — the ARIA progressbar scan sets them first; the text-scan fallback only fires when they are still `null`. If you change the default to `0`, a legitimately-zero session percentage is silently overwritten by the weekly value. This edge case is invisible in normal use and easy to break during refactoring.
2. **Cursor billing page requires waiting for both `"Included Usage"` AND `"tokens"`** — waiting for either one alone, or for a generic DOM selector, returns an empty model map because the data rows load after the heading. There is also a 2-second retry-once guard. Removing or loosening either wait causes silent empty model tables with no error.
3. **All three service UIs must be in English** — the scrapers match English text patterns (`"Resets on"`, `"Included Usage"`, `"tokens"`, `"Price per premium request"`). A non-English browser locale produces silent parse failures with no error thrown. The browser locale is explicitly forced to `en-US` in `scraper.js` for exactly this reason.
4. **The countdown timer uses raw ANSI cursor positioning** — `\x1b[2A\x1b[2K\r...\x1b[2B\r` moves up 2 lines, rewrites the hint, and moves back. The offset of 2 is load-bearing: it assumes the hint line is followed by exactly one blank trailing line. Adding or removing lines at the bottom of `renderDashboard` without adjusting this offset will corrupt the terminal display.

---

## 5. DECISION ARCHAEOLOGY

_Recover the decisions that shaped the project. Many were never written down. Some were made by not deciding._

### 5.1 Deliberate Decisions
_Choices you consciously made and can explain._

| Decision | When | Why | Would You Make It Again? |
|----------|------|-----|------------------------|
| Playwright + stealth plugin for scraping (not API calls) | v1 | Usage pages are React SPAs — JS execution required; stealth bypasses Cloudflare bot protection; no official APIs exist for these services | Yes |
| `Promise.allSettled` for parallel scraping | v1 | One failing scraper should not block the others; partial data is more useful than a full failure | Yes |
| Playwright storage state files for auth (`sessions/*.json`) | v1 | Avoids reimplementing auth flows; user logs in normally in a real headed browser; no credentials stored in code | Yes |
| Flat `cache.json` as the only persistence layer | v1 | Zero infrastructure; usage snapshots are ephemeral, not business records; instant setup | Yes |
| Zero web framework in `server.js` (Node built-in `http` only) | v1 | No extra runtime dependencies for the web view; server does one thing; `npm install` stays fast | Yes |
| Three separate bin commands (`fdcdash`, `fdcdashfull`, `fdcdashweb`) | v1 | Different use cases warrant different entry points; keeps each invocation unambiguous | Yes — though v2 adds subcommands under `fdcdash` |
| Node.js ESM (`"type": "module"`) | v1 | Modern JS; top-level `await`; consistent with Playwright's own module style | Yes |
| Plugin system driven by `subscriptions.json` for v2 | v2 plan | Adding a service in v1 requires touching 4 files; config-driven approach lets new plugins be added without changing core code | Yes |

### 5.2 Accidental Decisions
_Things that happened by default, inertia, or copy-paste. These are often the most important to surface._

| What Happened | How It Happened | Is It a Problem Now? |
|--------------|----------------|---------------------|
| All three scrapers in one file (`scraper.js`) | First scraper written alone; second and third added to the same file by inertia | Yes — 497 lines, three unrelated scrapers; the primary driver of the v2 plugin extraction |
| Short names used as cache keys (`claude`, `cursor`, `copilot`) | Most natural names when writing the hardcoded `SERVICES` array | Yes — v2 plugin ids (`claude-pro` etc.) don't match; breaking schema change required in `cache.json` and session filenames |
| `login.js` loops all services unconditionally | A for-loop over a fixed list was simpler than any selection UI | Yes — forces a full 3-service login flow even when only one session has expired |
| No `.gitignore` created | Repo was set up for personal use without anticipating public release | Yes — `cache.json` (personal usage data) and `sessions/` (live auth cookies) are unprotected |
| `normalizeData` / default field values duplicated in `dashboard.js` and inline in `server.js` | `server.js` is self-contained by design; browser JS was rewritten from scratch rather than shared | Moderate — the two implementations can drift; v2's new cache schema makes this worse if not resolved |
| `dashboard-compact.js` left as a passive 4-line shim | Quick solution to avoid duplicating `dashboard.js`; no subcommand routing was ever needed in v1 | Medium — v2 needs it to become a subcommand router for `fdcdash add` and `fdcdash login` |

### 5.3 Decisions That Need Revisiting
_Now that you're doing this audit, which past decisions are actively hurting the project?_

| Decision | Current Impact | Options | Effort to Change |
|----------|---------------|---------|-----------------|
| Monolithic `scraper.js` | Adding or modifying any scraper touches 497 lines of unrelated code; scrapers cannot be independently tested | Extract to `plugins/` (v2 plan) | Days |
| Short service names as cache keys | v2 plugin ids don't align; `cache.json` schema and session filenames both need migration; stale cache is unreadable by v2 | (a) Migrate cache schema + rename session files; (b) add a v1→v2 compatibility shim | Hours |
| No `.gitignore` | Personal usage data and live auth cookies unprotected against accidental commit | Add `.gitignore` immediately — 3 lines, 5 minutes | Minutes — do this now |
| `login.js` unconditional loop | Cannot re-login a single expired session; must sit through all three browser windows every time | Plugin-driven loop with optional id filter (v2 plan) | Hours |
| `dashboard-compact.js` as a passive shim | `fdcdash add` and `fdcdash login` have no routing path under the `fdcdash` bin | Promote to subcommand router (v2 Option A) | Hours |

---

## 6. GOALS — FROM HERE

_Now that you've documented reality, decide where you're going._

### 6.1 Why Are You Adopting This Framework Now?
_What triggered this? Be specific — the answer shapes everything below._

> The v1 codebase is useful but personal and closed — adding any new service requires editing four separate files, and the three services are baked into every layer of the rendering code. The goal of v2 is to turn FDCDash into a **general-purpose subscription usage dashboard** that any user can adopt: they install it, pick which of the supported subscriptions they have, and the dashboard displays exactly those — no hardcoded graphs, no assumptions about which services exist. The immediate trigger is adding **OpenCode Go** tracking, which exposed that the v1 architecture cannot accommodate it cleanly. At the same time, the `.gitignore` gap is a live security risk, the web dashboard is being dropped to reduce scope, and the plugin infrastructure is worth building properly now before the service list grows further.

### 6.2 The v2 Core Concept
_What v2 actually is — stated plainly._

> v2 is a **plugin-based terminal dashboard**. Each supported subscription is a self-contained plugin file. The user's active subscriptions are declared in `subscriptions.json`. The dashboard reads that file, loads only the relevant plugins, scrapes them in parallel, and renders the combined result — with no hardcoded knowledge of which services exist at the rendering layer. Any user with any combination of the supported subscriptions gets a correct dashboard automatically.

**Supported subscriptions in v2:**
| Plugin id | Service |
|---|---|
| `claude-pro` | Claude Pro |
| `cursor-pro` | Cursor Pro |
| `copilot-pro` | GitHub Copilot Pro |
| `opencode-go` | OpenCode Go |

**User-facing commands v2 must support:**

| Command | What it does |
|---|---|
| `fdcdash supported` | List all supported subscriptions (the full plugin catalogue) |
| `fdcdash list` | List all active subscriptions currently in `subscriptions.json` |
| `fdcdash add` | Interactive wizard — pick a supported subscription, log in, save session, append to `subscriptions.json` |
| `fdcdash remove <id>` | Remove a subscription from `subscriptions.json` and delete its session file |
| `fdcdash login <id>` | Re-login a single active subscription without touching others |
| `fdcdash` | Display all active subscriptions combined — compact view, no model tables (main use) |
| `fdcdashfull` | Display all active subscriptions combined — full view with per-model tables |
| `fdcdashfull --service <id>` | Display a single subscription only |

### 6.3 What Stays the Same?
_What's working well and should not be touched._

- All three existing scrapers (Claude Pro, Cursor Pro, Copilot Pro) — verified against live sites, logic is correct; extracted into plugins not rewritten
- Core terminal rendering: ANSI helpers, progress bars, Pace Preview structure, interactive mode (`r` / `q`)
- Playwright + stealth plugin auth pattern — no alternative; works reliably
- `Promise.allSettled` parallel scraping — partial data on failure is the right behaviour
- `cache.json` snapshot model — zero infrastructure, fits the use case

### 6.4 What Must Change?
_The non-negotiable improvements. Things that block progress if left alone._

1. **Add `.gitignore` immediately** — live security risk; `cache.json` and `sessions/` must be excluded before any further work
2. **Replace hardcoded render/scrape/login with plugin loop** — the entire point of v2; no service-specific code outside of `plugins/`
3. **Add `fdcdash remove <id>`** — not in the original v2 spec but required for a complete subscription management UX
4. **Add `fdcdash supported` and `fdcdash list`** — user must be able to discover what's supported and what they have configured without reading files
5. **Add `opencode-go` plugin** — the immediate trigger for the rewrite; three usage bars (rolling 5h, weekly, monthly) + Pace Preview rows for all three cycles
6. **Drop `server.js` and the web dashboard** — out of scope; `fdcdashweb` bin entry removed from `package.json`

### 6.5 What Should Change (Eventually)?
_Improvements that matter but aren't urgent._

1. **OpenCode Go scraper investigation** — the `/go` workspace page requires auth; the exact scrape approach (Playwright storage state vs. API token) needs hands-on inspection once the plugin scaffold is in place; also need to confirm the exact reset windows for the rolling (5h), weekly, and monthly graphs
2. **`cache.example.json`** — zeroed schema reference useful for new users; commit once v2 plugin ids are finalised
3. **Pace Preview for OpenCode Go has three rows** — rolling (5h), weekly, and monthly cycles all contribute rows; OpenCode Go will produce more Pace Preview rows than any other plugin; may need visual grouping or a separator to keep the section readable

### 6.6 Revised Project Goals
_Where is this project going from here? Concrete, measurable._

| Goal | Metric / Definition of Done | Priority | Timeline |
|------|----------------------------|----------|----------|
| Ship `.gitignore` | `cache.json` and `sessions/` excluded; not tracked by git | Must | Immediately |
| Plugin infrastructure | `plugins/` directory; `dashboard.js` renders from plugin loop with zero hardcoded service names | Must | Next |
| Extract claude-pro, cursor-pro, copilot-pro plugins | All three in `plugins/`; `scraper.js` deleted; existing behaviour unchanged | Must | With infrastructure |
| `fdcdash supported` + `fdcdash list` | Commands work; output is accurate | Must | With infrastructure |
| `fdcdash add` + `fdcdash remove <id>` | Full subscription lifecycle manageable from the CLI without editing files | Must | With infrastructure |
| `fdcdash login <id>` | Single-service re-login without triggering others | Must | With infrastructure |
| `opencode-go` plugin | Three usage bars visible (rolling 5h, weekly, monthly); three Pace Preview rows included | Must | After scaffold |
| Drop web dashboard | `server.js` deleted; `fdcdashweb` removed from `package.json` | Must | During v2 rewrite |
| `cache.example.json` | Committed zeroed schema covering all v2 plugin ids | Could | Before public release |

### 6.7 Explicit Non-Goals (New)
_Things you are deliberately NOT doing in the next phase._

- **Web dashboard** (`server.js` / `fdcdashweb`) — dropped entirely; terminal is the only interface going forward
- **New subscriptions beyond the v2 set** — Claude Max, Cursor Pro+, Copilot Pro+, Claude API are v3 scope; v2 ships exactly the four plugins above
- **Arbitrary user-defined plugins** — plugin system supports the known catalogue only; no mechanism for users to add their own plugin files
- **Automated tests** — not planned for this phase; manual verification against live sites remains the approach
- **CI/CD pipeline** — local `npm link` workflow is sufficient for a personal tool
- **Public npm release** — out of scope; tool stays local via `npm link`

---

## 7. RISK REGISTER

### 7.1 Known Risks (Existing)
_Risks that have been accumulating._

| Risk | Likelihood | Impact | Current Mitigation | Better Mitigation |
|------|-----------|--------|-------------------|------------------|
| Auth cookies and personal usage data committed to git | High | Critical | None — no `.gitignore` exists | Add `.gitignore` immediately (Priority 1 in §8.2) |
| Service UI changes break a scraper silently | High | High | Manual spot-checks when something looks wrong | No automated detection; accept the risk, fix reactively when it breaks |
| Playwright session expires mid-use | High | Medium | Error message tells user to re-run login | `fdcdash login <id>` in v2 makes re-login faster; no further mitigation needed |
| Cloudflare bot detection blocks a scraper | Medium | High | `puppeteer-extra-plugin-stealth` | No fallback if stealth stops working; keep stealth plugin updated |
| OpenCode Go page structure unknown — scraper may need a different approach | High | Medium | None — page not yet inspected | Investigate manually while logged in before writing the plugin; confirm reset windows for all three cycles (rolling 5h, weekly, monthly) |
| `cache.json` schema change between v1 and v2 breaks `--cached` on first v2 run | High | Low | None | v2 `normalizeData` must handle both old and new schema; add a migration guard |
| Session files not renamed before v2 login runs — v2 can't find sessions | High | Medium | Documented in §8.3 quick wins | Rename files as the first code action; gate v2 login on file existence check |

### 7.2 Migration Risks
_Risks introduced by the act of migrating from v1 to v2._

| Risk | Concern | Mitigation |
|------|---------|-----------|
| Scraper regression during plugin extraction | Copying scraper logic into plugins introduces a subtle bug — hard to notice without automated tests | Extract verbatim, do not refactor during extraction; smoke-test each plugin against the live site immediately after wiring up |
| Countdown timer breaks after render refactor | The ANSI cursor offset (`\x1b[2A`) is load-bearing and sensitive to line count changes | Copy the interactive/watch loop unchanged; only touch it if the line count at the bottom of `renderDashboard` changes, and adjust the offset explicitly |
| `dashboard.js` plugin loop silently skips a service | Dynamic `import()` failures are easy to swallow | Add explicit error logging for plugin load failures; never silently continue |
| `subscriptions.json` empty or missing on first v2 run | User hasn't run `fdcdash add` yet; dashboard renders nothing with no explanation | Detect empty/missing `subscriptions.json` at startup and print a clear `run fdcdash add to get started` message |
| OpenCode Go auth and cycle details unknown | Page requires auth; the exact reset windows for the rolling (5h), weekly, and monthly graphs need confirmation; shared `withPage` helper may not work if login flow differs | Investigate manually while logged in before building the plugin; if API token is available, prefer it over browser auth |
| Deleting `scraper.js` too early | v2 plugins not yet verified; removing the v1 fallback breaks the working dashboard | Keep `scraper.js` until all plugins are confirmed working against live sites; delete last |
| Scope creep during v2 build | Plugin system is clean and tempting — easy to start adding Claude API, Claude Max etc. | Hard stop at the four v2 plugins; anything else is v3 (§6.7) |

---

## 8. MIGRATION PLAN

### 8.1 Adoption Approach

_Pick one:_

- **🅰 Full audit, then build.md** — Best for projects in a natural pause (between versions, before a big push). Takes 1-2 days. Fill this entire document, then generate build.md from it.
- **🅱 Lightweight audit + rolling adoption** — Best for projects under active development that can't stop. Fill §1-§3 today (half a day). Fill §4-§5 over the next week as you touch code. Generate a preliminary build.md now, refine it as the audit fills in.
- **🅲 Crisis triage** — Best for projects that are on fire. Fill §1.4, §4.3 (debt), §4.5 (tribal knowledge), and §6.3 (must change) only. Generate a focused build.md covering only the immediate crisis. Backfill the rest when stable.

**Selected approach:** 🅰 — v1 is stable and working; this is a deliberate pause to plan the v2 rewrite properly before touching anything.

### 8.2 Priority Matrix — What to Fix First

_After completing the audit above, stack-rank your actions._

| Priority | Action | Why Now | Effort | Dependencies |
|----------|--------|--------|--------|-------------|
| 1 | Add `.gitignore` | Live security risk — auth cookies and personal data unprotected right now | Minutes | None |
| 2 | Delete `server.js`, remove `fdcdashweb` from `package.json` | Shrinks scope immediately; no reason to carry dead weight into the rewrite | Hours | None |
| 3 | Rename session files (`claude.json` → `claude-pro.json` etc.) | Unblocks v2 login; must happen before any v2 code runs | Minutes | None |
| 4 | Add infrastructure files (`lib/browser.js`, `subscriptions.json`, `cache.example.json`) | Foundation for everything below; zero breaking changes to v1 | Hours | `.gitignore` done |
| 5 | Extract `plugins/claude-pro.js`, `plugins/cursor-pro.js`, `plugins/copilot-pro.js` | Core of the plugin system; scrapers extracted verbatim, not rewritten | Hours | `lib/browser.js` done |
| 6 | Rework `dashboard.js` to plugin loop; add startup guard for empty `subscriptions.json` | Replaces hardcoded `SERVICES` / `SCRAPERS`; renders from whatever is in `subscriptions.json` | Days | Plugins extracted |
| 7 | Add `add.js`, `remove.js`; rework `login.js`; implement `fdcdash list` / `fdcdash supported` | Complete subscription management CLI; `dashboard-compact.js` becomes subcommand router | Days | `dashboard.js` working |
| 8 | Investigate OpenCode Go page structure, then add `opencode-go` plugin | New functionality — the original trigger for the rewrite; investigation required before coding | Hours | Plugin scaffold done |
| 9 | Delete `scraper.js`; update `package.json` bin; `npm link` | Final cleanup — only after all plugins verified against live sites | Hours | All plugins verified |

### 8.3 Quick Wins
_Things you can fix in under a day that disproportionately improve the project._

1. **Add `.gitignore`** — 5 minutes, closes the live security gap on auth cookies and usage data immediately
2. **Delete `server.js` and remove `fdcdashweb` from `package.json`** — 10 minutes, eliminates ~515 lines of out-of-scope code and clarifies what the project actually is
3. **Rename session files** (`sessions/claude.json` → `claude-pro.json`, `cursor.json` → `cursor-pro.json`, `copilot.json` → `copilot-pro.json`) — 5 minutes, unblocks the v2 login flow and eliminates the session-not-found risk before any v2 code runs

### 8.4 Things to Leave Alone
_Explicitly mark things that are ugly but working and not worth the risk of changing._

1. **All scraper logic in `scraper.js`** — correct and verified against live sites; when extracting into plugins, copy the function bodies verbatim and do not refactor or simplify
2. **ANSI rendering helpers in `dashboard.js`** (`bar()`, `pctColor()`, `hr()`, `fmtMins()`, `parseDashboardDate()`, `parseWeekdayReset()`, `addMonthsClamped()`, `cycleElapsedPct()`, `parseBillingStart()`) — copy wholesale into v2, do not touch
3. **Countdown timer ANSI escape sequence** (`\x1b[2A\x1b[2K\r...\x1b[2B\r` in `startCountdown`) — fragile, load-bearing, working; the offset of 2 assumes exactly one blank trailing line after the hint; do not modify without understanding the terminal cursor math
4. **Interactive / watch mode loop** (`dashboard.js:592–650`) — works correctly; carry forward unchanged into v2

---

## 9. OPEN QUESTIONS

_Everything you still don't know, even after the audit._

- [ ] **How does the OpenCode Go usage page authenticate?** — Is Playwright storage state sufficient (same approach as the other three plugins), or does OpenCode require a different login flow (OAuth redirect, API token, etc.)? Must be confirmed by inspecting the page while logged in before the plugin can be built.
- [ ] **What is the exact DOM / text structure of the OpenCode Go `/go` page?** — The three graphs (rolling 5h, weekly, monthly) are confirmed to exist, but the selector strategy, wait conditions, and text patterns the scraper needs to match are unknown. Needs hands-on inspection.
- [ ] **Are the reset windows for OpenCode Go fixed or user-specific?** — The rolling window is assumed to be 5h (same as Claude session), the weekly and monthly windows are assumed to follow calendar week/month. Need to confirm these are not account-specific or plan-specific values.
- [ ] **Should `fdcdash remove <id>` delete the session file or just remove from `subscriptions.json`?** — Deleting the session file is cleaner but irreversible without re-running `fdcdash add`. Keeping it allows fast re-add without re-login. Decision needed before implementing `remove`.
- [ ] **Should `--service` in v2 accept short names (`claude`, `cursor`) as a compatibility alias, or plugin ids only (`claude-pro`, `cursor-pro`)?** — V2BUILDOLD.md says short names are not supported; but existing muscle memory may make this a friction point. Decide before shipping.
- [ ] **Is there a public OpenCode API that could replace Playwright scraping for the Go plugin?** — An API token approach would be more reliable than browser scraping and avoid the Cloudflare/stealth dependency entirely. Worth checking OpenCode docs before building the scraper.

---

## 10. PROJECT METADATA

| Field | Value |
|-------|-------|
| Project name | FDCDash |
| Adoption date | 2026-04-19 |
| Audited by | FDC Dash |
| Repository | None yet — planned for open-source release when v2 is complete |
| Original kickstart.md exists? | No |
| Related documents | `BUILDOLD.md` (v1 architecture), `V2BUILDOLD.md` (v2 plugin spec), `adopt.md` (root — v1→v2 phase guide) |

---

> **Next step:** Feed this completed document to Opus to generate `build.md`.  
> **Recommended prompt:**  
> _"Here is my project adoption document for an existing, in-progress project. Generate a detailed build.md blueprint following the build.md template. This is NOT a greenfield project — respect what already exists and works. The implementation plan should start from the current state described in the audit, not from Phase 0. Focus the plan on: (1) stabilizing what's fragile, (2) closing the gaps I identified, (3) building toward the revised goals. Flag any risks or contradictions you see in my audit. Be direct about things I might be underestimating."_
>
> **Important:** When Opus generates build.md from this document, it should:
> - Skip or condense Phase 0 (Foundation) — most of it already exists
> - Start the implementation plan from your actual current state
> - Front-load debt reduction and risk mitigation before new features
> - Preserve ADRs for existing decisions marked "keep" in §5.1
> - Create new ADRs for decisions marked "revisit" in §5.3
> - Incorporate your priority matrix (§8.2) into the phase ordering
