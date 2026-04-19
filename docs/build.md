# BUILD.md — FDCDash v2 Blueprint & Build Plan

> **Purpose:** Living technical blueprint for the FDCDash v1→v2 migration. Generated from [docs/adopt.md](adopt.md) — a mid-project discovery audit of the existing v1 codebase. This is NOT a greenfield plan: v1 is functional and scraping works; the work ahead is a plugin-based rewrite that preserves verified scraper logic while replacing hardcoded service wiring with a config-driven plugin loop.
>
> **Source type:** Existing project adoption. Phase 0 is condensed (most foundation already exists). Plan front-loads debt reduction and stabilization before new features. ADRs include both inherited-and-kept decisions (§5.1 of adopt.md) and decisions being revisited (§5.3 of adopt.md).

---

## Contents

| | |
|---|---|
| [0. Document Control](#0-document-control) | [7. Deployment & Operations](#7-deployment--operations) |
| [1. Executive Summary](#1-executive-summary) | [8. Publishing & Distribution](#8-publishing--distribution) |
| [2. Architecture](#2-architecture) | [9. Launch Checklist](#9-launch-checklist) |
| &nbsp;&nbsp;[2.1 System Overview](#21-system-overview) | [10. Communication & Feedback](#10-communication--feedback) |
| &nbsp;&nbsp;[2.2 Component Breakdown](#22-component-breakdown) | [11. Open Questions](#11-open-questions-from-adoptmd-9-carried-forward) |
| &nbsp;&nbsp;[2.3 Data Architecture](#23-data-architecture) | [12. Risk Register](#12-risk-register-from-adoptmd-7-carried-forward) |
| &nbsp;&nbsp;[2.4 API Design](#24-api-design) | [13. Living Document Practices](#13-living-document-practices) |
| &nbsp;&nbsp;[2.5 Security Architecture](#25-security-architecture) | |
| &nbsp;&nbsp;[2.6 Dependencies & Integration Risk](#26-dependencies--integration-risk) | |
| &nbsp;&nbsp;[2.7 Key Architectural Decisions (ADRs)](#27-key-architectural-decisions-adrs) | |
| [3. Tech Stack](#3-tech-stack) | |
| [4. Implementation Plan](#4-implementation-plan) | |
| &nbsp;&nbsp;[Phase 0 — Pre-flight cleanup](#phase-0-pre-flight-cleanup) | |
| &nbsp;&nbsp;[Phase 1 — Plugin infrastructure](#phase-1-plugin-infrastructure) | |
| &nbsp;&nbsp;[Phase 2 — Subscription lifecycle](#phase-2-subscription-lifecycle) | |
| &nbsp;&nbsp;[Phase 3 — OpenCode Go plugin](#phase-3-opencode-go-plugin) | |
| &nbsp;&nbsp;[Phase 4 — Cleanup & cutover](#phase-4-cleanup--cutover) | |
| [5. Testing Strategy](#5-testing-strategy) | |
| [6. Debugging Playbook](#6-debugging-playbook) | |

---

## 0. DOCUMENT CONTROL

| Field | Value |
|-------|-------|
| Project | FDCDash |
| Version | 0.2.0 |
| Last updated | 2026-04-19 |
| Status | Complete |
| Source document | [docs/adopt.md](adopt.md) |
| Source type | Existing project adoption (v1→v2 migration) |

### Changelog

| Date | Version | Change | Author |
|------|---------|--------|--------|
| 2026-04-19 | 0.2.0 | Initial blueprint generated from adopt.md audit | FDC Dash |
| 2026-04-19 | 0.2.0 | All phases complete; launch checklist verified; status → Complete | FDC Dash |

---

## 1. EXECUTIVE SUMMARY

FDCDash is a local Node.js CLI that scrapes real-time usage/billing data from AI coding subscriptions (Claude Pro, Cursor Pro, GitHub Copilot Pro — and, in v2, OpenCode Go) and renders it in a terminal dashboard. v1 works but is hardcoded to three services across four files, which blocks adding OpenCode Go and any future plan. v2 replaces the monolithic wiring with a plugin system driven by `subscriptions.json`: each subscription becomes a self-contained file in `plugins/`, and the dashboard renders from whatever the user has active. Success = a user can `fdcdash add` any supported subscription, `fdcdash login <id>` a single expired session, and see a correct combined dashboard with no service-specific code outside `plugins/`. The core technical bet remains Playwright + stealth for scraping — verified reliable in v1 and unchanged in v2.

---

## 2. ARCHITECTURE

### 2.1 System Overview

v2 is a terminal-only CLI. The web dashboard (`server.js` / `fdcdashweb`) is dropped. A single `fdcdash` bin routes to subcommands; `fdcdashfull` stays as a convenience for the full-detail view.

```
                    ┌────────────────────────┐
                    │  fdcdash (bin router)  │
                    └───────────┬────────────┘
                                │
     ┌──────────┬──────────┬────┴─────┬─────────┬──────────┬──────────┐
     ▼          ▼          ▼          ▼         ▼          ▼          ▼
 supported    list        add     remove      login    dashboard   (default:
 (catalog)  (active)   (wizard) (by id)    (by id)    (render)    dashboard)
     │          │          │          │         │          │
     │          │          │          │         │          │
     │       reads       headed     edits     headed    reads
     │    subscriptions  browser   subs +    browser   subscriptions
     │      .json        + save    delete    + save    .json
     │                   session   session   session       │
     │                                                     ▼
     │                                           ┌────────────────┐
     │                                           │  plugin loop   │
     │                                           └───────┬────────┘
     │                                                   │
     │                  ┌────────────┬──────────────────┼──────────────┐
     │                  ▼            ▼                  ▼              ▼
     │           plugins/       plugins/          plugins/       plugins/
     │           claude-pro.js  cursor-pro.js     copilot-pro.js opencode-go.js
     │                  │            │                  │              │
     │                  └────────────┴─── lib/browser.js ──────────────┘
     │                                     (Playwright + stealth)
     │                                              │
     │                    ┌─────────────────────────┼─────────────────┐
     │                    ▼                         ▼                 ▼
     │             claude.ai              cursor.com           github.com /
     │             /settings/usage        /dashboard/*         opencode.*
     │                    │                         │                 │
     └────────────────────┴──── cache.json ◄────────┴─────────────────┘
                                    │
                           terminal render
                           (ANSI, progress bars, Pace Preview)
```

### 2.2 Component Breakdown

#### Component: `bin/fdcdash` (subcommand router)
- **Responsibility:** Parse `process.argv[2]`, dispatch to subcommand handler, or fall through to the default dashboard render.
- **Inputs:** CLI args.
- **Outputs:** Invokes one of: `supported`, `list`, `add`, `remove`, `login`, `dashboard` (default).
- **Technology:** Plain Node.js ESM; `dashboard-compact.js` is promoted from a passive shim to the actual router.
- **Key decisions & rationale:** Keep `fdcdashfull` as a second bin for muscle memory; every other new verb becomes a subcommand under `fdcdash`.

#### Component: `lib/browser.js`
- **Responsibility:** Shared Playwright helpers — `getBrowserLaunchOptions`, `createContext`, `withPage`, `ensureAuthenticated`, `DEFAULT_USER_AGENT`, browser locale forcing.
- **Inputs:** Session file path, URL, scrape function.
- **Outputs:** Page results, auth errors with remediation hints.
- **Technology:** `playwright-extra` + `puppeteer-extra-plugin-stealth`.
- **Key decisions & rationale:** Extracted from the duplication between v1 `scraper.js` and `login.js` (adopt.md §4.2). Single source of truth for browser setup.

#### Component: `plugins/<id>.js` (one per supported subscription)
- **Responsibility:** Self-contained module exporting (at minimum): `id`, `name`, `sessionFile`, `loginUrl`, `scrape(page, ensureAuth)`, `render(data, options)`, `paceRows(data)`.
- **Inputs:** A Playwright context with the plugin's session loaded.
- **Outputs:** A normalized data object matching the v2 cache schema; render fragments for terminal output; Pace Preview rows.
- **Technology:** Node.js ESM.
- **Key decisions & rationale:** Entire point of v2. Zero service-specific branching outside these files.

#### Component: `dashboard.js` (plugin loop renderer)
- **Responsibility:** Load `subscriptions.json`, import active plugins, scrape in parallel (`Promise.allSettled`), call each plugin's `render`, assemble Pace Preview, handle interactive/watch mode.
- **Inputs:** `subscriptions.json`, `sessions/*.json`, optional flags (`--cached`, `--no-models`, `--service <id>`).
- **Outputs:** ANSI terminal output; updates `cache.json`.
- **Technology:** Node.js ESM, dynamic `import()`.
- **Key decisions & rationale:** Keeps the verified rendering helpers from v1 unchanged (adopt.md §8.4); replaces only the hardcoded `SERVICES` / `SCRAPERS` arrays with a plugin loop.

#### Component: `add.js` / `remove.js` / `login.js` (lifecycle handlers)
- **Responsibility:** Interactive subscription management. `add` — pick from catalog, headed browser login, save session, append to `subscriptions.json`. `remove <id>` — delete from `subscriptions.json` + delete session file. `login <id>` — re-login a single active subscription.
- **Inputs:** CLI args, user interaction in a headed browser.
- **Outputs:** Mutations to `subscriptions.json` and `sessions/`.
- **Technology:** `lib/browser.js` + plugin-provided `loginUrl`.
- **Key decisions & rationale:** Replaces v1's unconditional 3-service loop (adopt.md §5.3). Per-plugin login is the primary UX win of v2 after the plugin system itself.

### 2.3 Data Architecture

#### Entities & Relationships

| Entity | Key Fields | Relationships | Storage |
|--------|-----------|---------------|---------|
| Subscription (active) | `id` (plugin id), optional per-plugin config | Maps 1:1 to `plugins/<id>.js` and `sessions/<id>.json` | `subscriptions.json` |
| Session | Playwright storage state (cookies, origins) | Owned by one subscription; filename = plugin id | `sessions/<id>.json` |
| Scrape snapshot | Per-plugin result object, keyed by plugin id | One entry per active subscription | `cache.json` |
| Plugin catalog entry | `id`, `name`, `loginUrl`, plugin module | Static — the set of supported subscriptions | Derived from files in `plugins/` |

#### Data Flow

**Happy path (`fdcdash` default):**
1. Read `subscriptions.json`. If empty or missing → print onboarding hint and exit.
2. For each entry, dynamically `import('./plugins/<id>.js')`.
3. Launch one Playwright browser; for each plugin in parallel, create a context from `sessions/<id>.json` and call `plugin.scrape(context)`.
4. `Promise.allSettled` — partial results are fine.
5. Write combined `{ <id>: data, ... }` object to `cache.json`.
6. Call each plugin's `render(data)`; assemble Pace Preview from each plugin's `paceRows(data)`; print.

**`--cached` path:** Read `cache.json`, run step 6 only.

**`fdcdash add`:** User picks from catalog; headed browser opens `loginUrl`; wait for user confirmation; write `sessions/<id>.json`; append `{ id }` to `subscriptions.json`.

**`fdcdash remove <id>`:** Remove from `subscriptions.json`; delete `sessions/<id>.json` (see open question in §9 — user decision needed before implementing).

**`fdcdash login <id>`:** Same as `add` but skips the catalog step and the `subscriptions.json` mutation; just rewrites the session file.

#### Storage Decisions

| Need | Solution | Rationale |
|------|----------|-----------|
| Primary data store | Flat JSON (`cache.json`) | Ephemeral usage snapshots; zero infra; inherited from v1 (ADR-001) |
| Active subscription config | `subscriptions.json` (committed shape, user-local content) | Config-driven plugin loop; human-readable and git-diff-friendly |
| Auth state | `sessions/<id>.json` (Playwright storage state) | Inherited from v1; no credentials in code (ADR-003) |
| Secrets management | None required | No API keys, no tokens (browser cookies only) |

### 2.4 API Design

Not applicable — FDCDash is a local CLI with no network API of its own.

**CLI surface (user-facing commands):**

| Command | Purpose | Notes |
|---------|---------|-------|
| `fdcdash` | Compact dashboard of all active subscriptions | Default — no subcommand |
| `fdcdash supported` | Print the full plugin catalog | Discovery |
| `fdcdash list` | Print active subscriptions from `subscriptions.json` | Current-state inspection |
| `fdcdash add` | Interactive: pick from catalog, log in, append | Headed browser |
| `fdcdash remove <id>` | Remove from `subscriptions.json` + delete session | Subject to open question (§9) |
| `fdcdash login <id>` | Re-login a single active subscription | Headed browser |
| `fdcdash --cached` | Render from last `cache.json` without scraping | Instant view |
| `fdcdashfull` | Full dashboard with per-model token tables | Second bin |
| `fdcdashfull --service <id>` | Single-subscription view | Plugin id only — see open question (§9) |

### 2.5 Security Architecture

- **Authentication:** User logs in via real headed Chromium; Playwright storage state persisted to `sessions/<id>.json`. No credential handling in FDCDash itself.
- **Authorization:** Out of scope — single-user local tool.
- **Data encryption:** None at rest. Session files contain live auth cookies — they are protected only by filesystem permissions.
- **Input validation:** Minimal — CLI args against a known plugin id list; `subscriptions.json` validated on load (plugin id must exist in `plugins/`).
- **Dependency security:** `npm audit` pre-release; Playwright and stealth plugin are the only non-trivial deps.
- **Secrets handling:** **Critical, immediate:** `.gitignore` must exclude `cache.json` and `sessions/` before any other v2 work (adopt.md §6.4, §7.1, §8.3). This is a live risk on the current repo.

### 2.6 Dependencies & Integration Risk

| Dependency | Type | What It Does | Criticality | Fallback If It Dies |
|-----------|------|-------------|-------------|--------------------|
| `claude.ai/settings/usage` | Scrape target | Source of Claude session + weekly usage | Critical for claude-pro plugin | Plugin fails; other plugins unaffected (`Promise.allSettled`) |
| `cursor.com/dashboard/spending` + `/billing` | Scrape target | Cursor quota % and per-model tokens | Critical for cursor-pro plugin | Plugin fails as a unit (two-step scraper); others unaffected |
| `github.com/settings/billing/premium_requests_usage` | Scrape target | Copilot request usage and models | Critical for copilot-pro plugin | Plugin fails; others unaffected |
| OpenCode Go `/go` workspace page | Scrape target | Rolling 5h, weekly, monthly usage | Critical for opencode-go plugin | Plugin fails; others unaffected. **Auth and DOM unknown — see §9** |
| `playwright` | npm (runtime) | Headless browser engine | Locked in — total failure if it breaks | No fallback; pin version, upgrade deliberately |
| `playwright-extra` | npm (runtime) | Plugin wrapper for stealth | Locked in | Fall back to raw `playwright` only if stealth becomes unnecessary |
| `puppeteer-extra-plugin-stealth` | npm (runtime) | Bypass Cloudflare bot detection | High — scrapers will likely get bot-blocked without it | No automated fallback; monitor stealth plugin maintenance |
| Chromium (bundled via Playwright) | Browser binary | Actual browser | Locked in | Reinstall via `npx playwright install chromium` |

**Risk notes per dependency:**
- Service pages are the highest-risk dependency class: they can change UI text or DOM structure without notice and break a scraper silently. v1 has no automated detection for this; v2 does not change that (adopt.md §7.1). Acceptance: reactive fix on breakage.
- OpenCode Go is the only new dependency in v2 and the only one with unknown properties (auth model, DOM structure, reset windows). **Investigate before coding** (§4.2 Phase 2).

### 2.7 Key Architectural Decisions (ADRs)

#### ADR-001: Playwright + stealth for scraping (inherited, kept)
- **Context:** None of the three v1 services (or OpenCode Go) publish a stable public usage API. All render usage data in React SPAs behind Cloudflare.
- **Decision:** Use `playwright-extra` with `puppeteer-extra-plugin-stealth`, authenticated via persisted storage state.
- **Alternatives considered:** Direct API calls (no stable APIs exist); reverse-engineered internal APIs (brittle, ToS-adjacent); raw Playwright without stealth (Cloudflare blocks).
- **Consequences:** Scraper breakage on UI changes is an accepted ongoing risk. Each service runs a real Chromium — higher resource cost than API calls but acceptable for an on-demand CLI.

#### ADR-002: `Promise.allSettled` for parallel scraping (inherited, kept)
- **Context:** Users want a combined view; one failing service should not block the others.
- **Decision:** Scrape all active plugins in parallel with `Promise.allSettled`; render partial data with per-plugin error states.
- **Alternatives considered:** `Promise.all` (one failure = total failure — rejected); sequential scraping (slower, same failure blast radius).
- **Consequences:** Renderer must handle per-plugin error/missing states gracefully; `normalizeData` in v2 must tolerate failed entries.

#### ADR-003: Playwright storage state for auth (inherited, kept)
- **Context:** Three distinct auth systems (Google OAuth, email-password, GitHub OAuth). Reimplementing each is a maintenance trap.
- **Decision:** User logs in via headed Chromium; Playwright's storage state (`sessions/<id>.json`) is persisted and reused for headless scraping.
- **Alternatives considered:** Per-service API tokens (don't exist for these services); credential storage (rejected — storing passwords is worse than storing cookies).
- **Consequences:** Sessions expire; users must re-login periodically. v2's `fdcdash login <id>` is the UX mitigation.

#### ADR-004: Flat `cache.json` as only persistence (inherited, kept)
- **Context:** Usage snapshots are ephemeral, not business records; no historical tracking in scope.
- **Decision:** Overwrite a single JSON file on each scrape; read it for `--cached` and for the web view (web view removed in v2).
- **Alternatives considered:** SQLite (overkill), per-scrape timestamped files (unbounded growth for no current use case).
- **Consequences:** Schema changes are breaking (v1→v2 is one such change — see ADR-006). No history.

#### ADR-005: Node.js ESM + no web framework (inherited, kept)
- **Context:** Keep dependencies minimal and startup fast for a CLI.
- **Decision:** `"type": "module"`, top-level `await`, Node.js built-in `http` for any future servers.
- **Alternatives considered:** CommonJS (older, no top-level await); Express/Fastify (unnecessary for a single-purpose local server).
- **Consequences:** Node 18+ required. Dynamic `import()` is the natural fit for the plugin loader — this is why v2's plugin system is ergonomic.

#### ADR-006: Plugin system driven by `subscriptions.json` (new, supersedes v1 hardcoded SERVICES)
- **Context:** v1 bakes the 3-service list into `scraper.js`, `dashboard.js`, `login.js`, and `server.js`. Adding OpenCode Go (the trigger for v2) requires editing every file. This is unacceptable going forward.
- **Decision:** A `plugins/` directory; each plugin is a self-contained ES module. `subscriptions.json` is an array of `{ id }` declaring the user's active set. `dashboard.js` dynamically imports and invokes only the active plugins. Zero service-specific code outside `plugins/`.
- **Alternatives considered:** Hardcoded v2 list with a bigger service array (doesn't solve extensibility); user-authored arbitrary plugins (rejected — §6.7 non-goal; no public plugin API surface is worth designing for a 4-plugin catalog).
- **Consequences:** Cache schema rekeyed from short names (`claude`) to plugin ids (`claude-pro`); session filenames rename to match. Dashboard rendering helpers stay unchanged; only the driver loop changes.

#### ADR-007: Drop the web dashboard (new, supersedes v1 `server.js`)
- **Context:** `server.js` is 515 lines with ~300 lines of embedded HTML/CSS/JS. It duplicates `normalizeData` and default-field logic from `dashboard.js`. It is not a primary UX path.
- **Decision:** Delete `server.js`, remove `fdcdashweb` from `package.json`. Terminal-only from v2 onwards.
- **Alternatives considered:** Keep the web view and refactor the duplication (rejected — scope bloat during a foundational rewrite); port to a lightweight framework (rejected — not wanted, see ADR-005).
- **Consequences:** Users who relied on the browser auto-refresh view lose it. Mitigated by `fdcdash` being a fast local call.

#### ADR-008: Plugin ids as the canonical identifier (new, revisits short-name convention from v1)
- **Context:** v1 used `claude` / `cursor` / `copilot` as short service identifiers in both `cache.json` keys and `sessions/` filenames. v2 supports multiple Claude plans (future Claude Max), so a plan-qualified id is required.
- **Decision:** Plugin id is the canonical identifier everywhere: cache keys, session filenames, CLI `--service <id>`, `subscriptions.json` entries.
- **Alternatives considered:** Compatibility alias layer accepting short names for `--service` (open question — §9; decision deferred to pre-ship).
- **Consequences:** Existing v1 sessions must be renamed (`claude.json` → `claude-pro.json`) as the first code action (§4.2 Phase 1). Existing v1 `cache.json` is unreadable by v2 — migration guard required in `normalizeData`.

---

## 3. TECH STACK

### 3.1 Stack Overview

| Layer | Technology | Version | Rationale |
|-------|-----------|---------|-----------|
| Language | JavaScript (ESM) | Node.js 18+ | Inherited; `"type": "module"`, top-level await |
| Framework | None | — | Intentional (ADR-005) |
| Database | None (flat JSON) | — | Ephemeral snapshots (ADR-004) |
| Config | `subscriptions.json` | — | New in v2 (ADR-006) |
| Auth | Playwright storage state | — | Inherited (ADR-003) |
| Browser | Chromium via `playwright` | `^1.44.0` (consider bump) | Pin deliberately; bump on a separate PR |
| Stealth | `playwright-extra` + `puppeteer-extra-plugin-stealth` | `^4.3.6` / `^2.11.2` | Cloudflare bypass (ADR-001) |
| Hosting | Local machine only | — | `npm link`; not published |
| CI/CD | None | — | Non-goal for v2 (adopt.md §6.7) |
| Monitoring | None | — | Non-goal for v2 |
| Error tracking | None | — | Non-goal for v2 |

### 3.2 Development Environment

```bash
# Prerequisites
node --version   # >= 18
npm --version

# Setup
npm install
npx playwright install chromium

# Link for global fdcdash / fdcdashfull
npm link

# First-run flow
fdcdash add                    # add a subscription interactively
fdcdash                        # see the dashboard

# Re-login a single expired session
fdcdash login <plugin-id>

# Cached view (no scrape)
fdcdash --cached
```

### 3.3 Repository Structure

**Target v2 layout:**

```
fdcdash/
├── .gitignore                        (NEW — Priority 1)
├── README.md
├── package.json                      (bin: fdcdash, fdcdashfull — fdcdashweb removed)
├── package-lock.json
├── subscriptions.json                (NEW — user-local active set; may start empty)
├── cache.example.json                (NEW — zeroed reference schema; optional)
├── bin/
│   └── fdcdash                       (or keep dashboard-compact.js as the router)
├── lib/
│   └── browser.js                    (NEW — shared Playwright helpers)
├── plugins/
│   ├── claude-pro.js                 (NEW — extracted from scraper.js)
│   ├── cursor-pro.js                 (NEW — extracted from scraper.js)
│   ├── copilot-pro.js                (NEW — extracted from scraper.js)
│   └── opencode-go.js                (NEW — after investigation)
├── dashboard.js                      (reworked — plugin loop, no hardcoded services)
├── add.js                            (NEW)
├── remove.js                         (NEW)
├── login.js                          (reworked — single plugin by id)
├── sessions/                         (gitignored; runtime only)
│   ├── claude-pro.json               (renamed from claude.json)
│   ├── cursor-pro.json               (renamed from cursor.json)
│   └── copilot-pro.json              (renamed from copilot.json)
├── cache.json                        (gitignored; runtime only)
└── docs/
    ├── adopt.md
    ├── build.md
    ├── BUILDOLD.md
    └── V2BUILDOLD.md
```

**Files deleted in v2:** `server.js`, `scraper.js` (after all plugins verified — last action per §4.2 Phase 5).

---

## 4. IMPLEMENTATION PLAN

### 4.1 Phase Overview

Phase numbering here reflects **the work remaining**, not a greenfield lifecycle. Phase 0 (foundation) is condensed because most of it exists; phases are ordered to front-load risk (debt + security) before functionality (adopt.md §8.2 priority matrix).

| Phase | Name | Duration | Goal | Exit Criteria |
|-------|------|----------|------|---------------|
| 0 | Pre-flight cleanup | < 1 day | Close security gap, shrink scope, prepare for rename | `.gitignore` committed; `server.js` + `fdcdashweb` removed; sessions renamed |
| 1 | Plugin infrastructure | 1–2 days | Extract shared helpers + scaffold plugin loader | `lib/browser.js` exists; three plugins extracted verbatim; dashboard runs via plugin loop; existing behavior unchanged |
| 2 | Subscription lifecycle | 2–3 days | Full CLI management (add, remove, list, supported, login <id>) | Users can manage subscriptions from the CLI with no file editing |
| 3 | OpenCode Go plugin | 1–2 days (after investigation spike) | New functionality — the v2 trigger | Three usage bars + three Pace Preview rows render correctly from live site |
| 4 | Cleanup & cutover | < 1 day | Remove v1 fallbacks | `scraper.js` deleted; `package.json` bin entries final; `npm link` verified clean |

### 4.2 Detailed Phase Breakdown

#### Phase 0: Pre-flight cleanup

_Goal: Stop the bleeding. These are quick wins with disproportionate impact (adopt.md §8.3)._

- [x] **Priority 1:** Add `.gitignore` with at minimum `cache.json`, `sessions/`, `node_modules/`, `.env`. **Do this first.** Live security risk until it lands.
- [x] If `cache.json` or `sessions/` were ever committed — N/A: project has no git history (no git repo at time of v2 work).
- [x] **Priority 2:** Delete `server.js`; remove `fdcdashweb` bin entry from `package.json`; update `README.md` to remove web dashboard references.
- [x] **Priority 3:** Rename session files in place: `sessions/claude.json` → `claude-pro.json`, `cursor.json` → `cursor-pro.json`, `copilot.json` → `copilot-pro.json`.
- [x] v1 compatibility: tolerated breakage; Phase 1 replaced v1 wiring immediately.

**Exit criteria:** Repo is safe to push publicly (no secrets). Scope is terminal-only. Session filenames match v2 plugin ids.

#### Phase 1: Plugin infrastructure

_Goal: Replace hardcoded service wiring with a plugin loop, without changing user-visible behavior for the three existing plugins._

| Task ID | Task | Depends On | Est. Effort | Status |
|---------|------|------------|-------------|--------|
| 1.1 | Create `lib/browser.js` — extract `getBrowserLaunchOptions`, `createContext`, `withPage`, `ensureAuthenticated`, `DEFAULT_USER_AGENT`, locale forcing (`en-US`) from v1 `scraper.js` and `login.js`. Do not refactor logic. | Phase 0 | 2h | Done |
| 1.2 | Define plugin contract (shape: `id`, `name`, `sessionFile`, `loginUrl`, `scrape`, `render`, `paceRows`). Document in header comment of first plugin. | 1.1 | 30m | Done |
| 1.3 | Create `plugins/claude-pro.js` — copy Claude scraper function body verbatim from `scraper.js`. Do not refactor. Preserve the `null` vs. `0` initialization of `session_pct`/`weekly_pct` (adopt.md §4.5 #1). | 1.1, 1.2 | 2h | Done |
| 1.4 | Create `plugins/cursor-pro.js` — copy Cursor scraper verbatim. Preserve the `"Included Usage"` AND `"tokens"` wait + 2s retry guard (adopt.md §4.5 #2). | 1.1, 1.2 | 2h | Done |
| 1.5 | Create `plugins/copilot-pro.js` — copy Copilot scraper verbatim. | 1.1, 1.2 | 2h | Done |
| 1.6 | Create `subscriptions.json` with the three existing plugin ids (temporary seed — will be user-managed once `add`/`remove` land). | — | 5m | Done |
| 1.7 | Rework `dashboard.js`: remove hardcoded `SERVICES` / `SCRAPERS`; add plugin loader that reads `subscriptions.json`, dynamically imports each active plugin, scrapes in parallel. **Keep all rendering helpers untouched** (adopt.md §8.4 — `bar`, `pctColor`, `hr`, `fmtMins`, etc.). | 1.3, 1.4, 1.5, 1.6 | 4h | Done |
| 1.8 | Add startup guard: empty or missing `subscriptions.json` prints `run fdcdash add to get started` and exits cleanly (risk R-4 in §2.6 of this doc / adopt.md §7.2). | 1.7 | 15m | Done |
| 1.9 | Add explicit error logging on plugin import failure (do not silently skip — risk R-3). | 1.7 | 15m | Done |
| 1.10 | Extend `normalizeData` to handle the v1→v2 cache schema transition: if `cache.json` has old short-name keys, discard (or map them). Do not crash on first v2 run against a stale cache. | 1.7 | 30m | Done |
| 1.11 | Smoke test each plugin against live site via `fdcdashfull --service <id>`. Compare output to pre-refactor output field-by-field. | 1.7 | 1h | Done |
| 1.12 | Verify interactive/watch mode still works (`r` / `q`) and countdown timer renders correctly. **Do not touch the `\x1b[2A` ANSI offset** unless the trailing line count of `renderDashboard` changed (adopt.md §4.5 #4, §7.2). | 1.7 | 30m | Done |

**Exit criteria:** `fdcdash` and `fdcdashfull` produce output indistinguishable from v1 for the three existing services. No service-specific names appear in `dashboard.js`. `scraper.js` is still present as a fallback — not yet deleted.

#### Phase 2: Subscription lifecycle

_Goal: Let users manage subscriptions without editing files. `dashboard-compact.js` is promoted from shim to router._

| Task ID | Task | Depends On | Est. Effort | Status |
|---------|------|------------|-------------|--------|
| 2.1 | Promote `dashboard-compact.js` (or new `bin/fdcdash`) to subcommand router: `supported`, `list`, `add`, `remove`, `login`, default→dashboard. Keep `--no-models` injection for the compact default. | Phase 1 | 2h | Done |
| 2.2 | Implement `fdcdash supported` — list every file in `plugins/` with its `id` and `name` from the plugin module. | 2.1 | 30m | Done |
| 2.3 | Implement `fdcdash list` — read `subscriptions.json`, print active ids with human names. | 2.1 | 30m | Done |
| 2.4 | Create `add.js` and wire to `fdcdash add`: prompt user to pick from `supported`, open headed browser to `plugin.loginUrl`, wait for confirmation, save `sessions/<id>.json`, append `{ id }` to `subscriptions.json`. Reject if id already active. | 2.1, Phase 1 | 3h | Done |
| 2.5 | Create `remove.js` and wire to `fdcdash remove <id>`: remove from `subscriptions.json`; **decide per open question §9** whether to delete the session file. Default: delete (cleaner); document the choice in changelog. | 2.1 | 1h | Done |
| 2.6 | Rework `login.js` to `fdcdash login <id>`: reject if `<id>` not in `subscriptions.json`; open headed browser; save session. Remove the unconditional 3-service loop (adopt.md §5.3). | 2.1, Phase 1 | 2h | Done |
| 2.7 | Decide and apply open question §9: does `--service` in `fdcdashfull` accept only plugin ids, or also short-name aliases? Default: plugin ids only (per V2BUILDOLD.md). | 2.1 | 30m | Done |
| 2.8 | End-to-end smoke test: from empty `subscriptions.json`, run `fdcdash` → hint message; `fdcdash add` → add claude-pro → `fdcdash` → renders claude only; `fdcdash login claude-pro` → re-login; `fdcdash remove claude-pro` → empty state restored. | 2.2–2.6 | 1h | Done |

**Exit criteria:** Full lifecycle works without any file editing by the user. v1 `login.js` semantics are gone.

#### Phase 3: OpenCode Go plugin

_Goal: Ship the feature that triggered v2. **Investigation comes first — do not code blind.**_

| Task ID | Task | Depends On | Est. Effort | Status |
|---------|------|------------|-------------|--------|
| 3.1 | **Spike:** Log in to OpenCode Go manually while signed in. Confirm: (a) auth model — does Playwright storage state work the same as the other plugins, or is there an API token / OAuth redirect? (b) DOM structure and text patterns of the three graphs. (c) Reset windows — are rolling=5h, weekly, monthly fixed, or account-specific? (d) Is there a public API that would be more reliable than scraping? (Open questions §9.) | Phase 2 | 2–4h | Done |
| 3.2 | Based on 3.1, decide: Playwright scrape or API token? If API: new auth path — may need a token prompt in `add.js`. If scrape: standard plugin shape. | 3.1 | 30m | Done |
| 3.3 | Create `plugins/opencode-go.js` per the decided approach. Three usage bars (rolling 5h, weekly, monthly). Three `paceRows` entries. | 3.2 | 4h | Done |
| 3.4 | Verify Pace Preview rendering with 3 extra rows — readability check. If the section feels cluttered, consider a visual group/separator (adopt.md §6.5). | 3.3 | 30m | Done |
| 3.5 | Smoke test against live site: `fdcdash add` → pick opencode-go → `fdcdash` → verify all three bars show real values. | 3.3 | 30m | Done |

**Exit criteria:** OpenCode Go renders correctly as a first-class plugin alongside the other three.

#### Phase 4: Cleanup & cutover

| Task ID | Task | Depends On | Est. Effort | Status |
|---------|------|------------|-------------|--------|
| 4.1 | Delete `scraper.js`. **Only after all four plugins verified against live sites** (adopt.md §7.2 — do not delete early). | Phase 3 | 5m | Done |
| 4.2 | Final `package.json` pass: confirm bins are exactly `fdcdash` + `fdcdashfull`; version bump; scripts cleaned up. | 4.1 | 15m | Done |
| 4.3 | `npm unlink && npm link` to verify global install works from a clean state. Test all commands fresh. | 4.2 | 15m | Done |
| 4.4 | Optional: commit `cache.example.json` (zeroed schema covering all four plugin ids) for new-user reference (adopt.md §6.5). | 4.2 | 15m | Done |
| 4.5 | Update `README.md` to reflect v2 CLI and remove v1 references (web dashboard, unconditional login, etc.). | 4.2 | 1h | Done |

**Exit criteria:** No v1 code paths remain. `npm link` on a clean clone produces a working v2.

**LLM Usage (all phases):** This is a solo refactor against a working codebase. Claude Code (Opus or Sonnet) handles the extraction and rewiring. Opus is worth escalating to for: the OpenCode Go spike interpretation (3.1→3.2), any edge case in the plugin contract design, and the `normalizeData` migration logic.

---

## 5. TESTING STRATEGY

### 5.1 Testing Reality

v1 has zero automated tests (adopt.md §4.4). v2 does not add them — automated tests are an explicit non-goal for this phase (adopt.md §6.7). Verification is **manual smoke testing against live sites**. Be honest about this: the risk is real but accepted.

| Level | What | How | When |
|-------|------|-----|------|
| Manual smoke | Compare plugin output to live site | Run `fdcdashfull --service <id>`, open the site in a browser, diff values | After every plugin change |
| Field-by-field diff | Pre- vs post-refactor output | Capture v1 output before Phase 1; compare to v2 output after 1.11 | Phase 1 exit |
| Lifecycle smoke | `add` → render → `login` → `remove` → empty-state hint | `npm run smoke:lifecycle` automates empty→claude-only→remove→hint (see `scripts/smoke-lifecycle.mjs`); confirm `fdcdash add` / `fdcdash login` manually when needed | Phase 2 exit |

### 5.2 What to Test (in order of importance)

1. **Each plugin's numbers match the live site** — percentages, reset dates, per-model token counts. This is the only thing users care about.
2. **Parallel-scrape partial-failure path** — kill one scraper mid-run (e.g., rename a session file); verify others still render with an error for the failed plugin.
3. **Empty/missing `subscriptions.json`** — hint message, no crash.
4. **Stale v1 `cache.json`** — first v2 run doesn't crash on old schema keys.
5. **`--cached` after failed scrape** — still renders last good data.
6. **Interactive/watch mode** — `r` rescrapes, `q` quits, countdown timer displays correctly. **`--smoke-once`** runs one render plus ~2.6s of countdown ticks (exercises the `\x1b[2A` refresh line) without blocking on keys; use a normal `fdcdash` run on a TTY to confirm `r` / `q`.

### 5.3 What NOT to Test

- Playwright / stealth internals.
- ANSI rendering output character-by-character (visual inspection is enough).
- Hypothetical plugin-contract edge cases the current 4 plugins don't exercise.

---

## 6. DEBUGGING PLAYBOOK

### 6.1 Scraper Breakage (most common)

| Symptom | Likely Cause | First Check |
|---------|-------------|-------------|
| Empty model table | Site DOM changed; wait condition no longer matches | Open page in headed mode; inspect the element the scraper waits for |
| `session_pct` is `0` when it should be something else | Someone changed the `null` init to `0` and broke the fallback | Check plugin init — must be `null` (adopt.md §4.5 #1) |
| Silent parse failure, all fields empty | Browser locale non-English | Verify `en-US` locale forcing in `lib/browser.js` (adopt.md §4.5 #3) |
| Cloudflare page loads instead of dashboard | Stealth plugin broken or UA changed | Try running headed; update stealth plugin |
| "Not logged in" on a session that worked yesterday | Session expired | `fdcdash login <id>` |

### 6.2 Plugin Loader Issues

| Symptom | Likely Cause | First Check |
|---------|-------------|-------------|
| Plugin silently skipped | Dynamic `import()` failure swallowed | Check error logging added in task 1.9 |
| `subscriptions.json` entry points to a missing plugin file | User edited the file directly, or plugin deleted | List `plugins/` vs. `subscriptions.json` |
| Terminal output corrupted after render | ANSI offset in countdown timer out of sync with render line count | Re-check `\x1b[2A` offset — assumes 1 blank trailing line (adopt.md §4.5 #4) |

### 6.3 When to Use LLMs for Debugging

| Situation | Model | Approach |
|-----------|-------|----------|
| Selector no longer matches after site update | Sonnet | Paste the new DOM snippet; ask for updated selector |
| Plugin contract edge case | Opus | Paste the plugin + dashboard loader; ask what contract assumption breaks |
| OpenCode Go DOM unknown | Opus | Paste live page HTML; ask for scrape strategy |
| `normalizeData` migration edge case | Opus | Paste old + new schema; ask for a migration path |

---

## 7. DEPLOYMENT & OPERATIONS

### 7.1 Environments

| Environment | Purpose | URL | Deploy Trigger |
|-------------|---------|-----|---------------|
| Local | Only environment | — (CLI) | `npm link` |

No dev/staging/prod distinction. This is a personal local tool.

### 7.2 Deployment Pipeline

```
git push → (no CI) → npm link on user's machine
```

Non-goal per adopt.md §6.7. A CI pipeline would be appropriate only if/when v2 ships publicly — v3 concern.

### 7.3 Rollback Procedure

1. `git checkout <last-working-commit>`
2. `npm link` again if bin entries changed.
3. If cache schema changed between versions, `rm cache.json` to force a fresh scrape.
4. If session filenames changed between versions, restore/rename the old files or re-run `fdcdash add` for affected plugins.

### 7.4 Monitoring & Alerting

None. Failure mode is a user noticing bad numbers and re-running with `fdcdashfull`.

---

## 8. PUBLISHING & DISTRIBUTION

Non-goal for v2 (adopt.md §6.7). Tool stays local via `npm link`. v3 may consider public npm release once the plugin catalog is more stable and the OpenCode Go plugin has matured.

---

## 9. LAUNCH CHECKLIST

_"Launch" here = v2 is ready for the owner to adopt in daily use and open-source the repo. Scoped accordingly — most of a full launch checklist does not apply._

### Security (mandatory)
- [x] `.gitignore` committed with `cache.json`, `sessions/`, `node_modules/`, `.env`
- [x] `git log --all -- cache.json sessions/` — N/A: no git repo at time of v2 work; no history to scrub
- [x] Session files exist on disk only in the user's clone, never in the repo

### Functional
- [x] All four plugins render correct live values (manual diff against each service — LOG-012, LOG-023, LOG-027)
- [x] `fdcdash add` / `remove` / `login <id>` / `list` / `supported` all work end-to-end (LOG-027)
- [x] Empty `subscriptions.json` produces a clear onboarding hint (LOG-027)
- [x] Stale v1 `cache.json` does not crash first v2 run (LOG-011)
- [x] Partial scrape failure renders per-plugin error inline, not a total failure (LOG-027)
- [x] Interactive mode (`r` / `q`) + countdown timer work without terminal corruption (LOG-028)

### Cleanup
- [x] `scraper.js` deleted (LOG-024)
- [x] `server.js` deleted; `fdcdashweb` removed from `package.json` (LOG-002)
- [x] `README.md` updated — no v1 web dashboard references, accurate CLI surface (LOG-025)

### Open questions resolved (§9 below)
- [x] `remove` behavior for session files decided and documented (delete session file on remove — LOG-016)
- [x] `--service` short-name alias decided (plugin ids only — LOG-016)
- [x] OpenCode Go auth approach decided (external-Chrome flow; `manualLogin: 'external-chrome'` — LOG-022)
- [x] OpenCode Go reset windows confirmed (rolling=5h, weekly, monthly fixed — LOG-023)

---

## 10. COMMUNICATION & FEEDBACK

Solo project. Skipped per the build.md template guidance for small projects. Any feedback comes directly from the owner's daily use.

---

## 11. OPEN QUESTIONS (from adopt.md §9, carried forward)

Decisions required before the relevant phase can close.

- [x] **OpenCode Go authentication.** Standard Playwright storage state blocked by Google; resolved with `manualLogin: 'external-chrome'` — external Chrome window with CDP import. → **Resolved 2026-04-19** (LOG-022).
- [x] **OpenCode Go DOM / text structure.** Scrapes `[data-slot="usage-item"]` elements; wait condition on ≥3 items present. → **Resolved 2026-04-19** (LOG-020, LOG-023).
- [x] **OpenCode Go reset windows.** Fixed: rolling=5h, weekly=7d, monthly=1 calendar month. → **Resolved 2026-04-19** (LOG-023).
- [x] **`remove` behavior for session files.** Delete (cleaner, irreversible without re-login) or keep (faster re-add, stale cookies linger)? Default: delete. → **Resolved 2026-04-19:** delete session file (LOG-016).
- [x] **`--service` short-name aliases.** Accept `claude` / `cursor` / `copilot` as aliases for muscle memory, or plugin ids only? Default: plugin ids only per V2BUILDOLD.md. → **Resolved 2026-04-19:** plugin ids only (`dashboard.js` `parseServiceArg`).
- [x] **OpenCode public API.** No stable public API found; scraping chosen. → **Resolved 2026-04-19** (LOG-019).

---

## 12. RISK REGISTER (from adopt.md §7, carried forward)

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|-----------|
| Auth cookies / personal data in git | **High (live now)** | Critical | **Phase 0 Priority 1 — `.gitignore` immediately** |
| Service UI change breaks a scraper | High | High | Accept; reactive fix |
| Playwright session expires | High | Medium | `fdcdash login <id>` in Phase 2 is the UX mitigation |
| Cloudflare blocks after stealth change | Medium | High | Keep stealth plugin updated; no automated fallback |
| OpenCode Go page structure unknown | High | Medium | Phase 3.1 spike — investigate before coding |
| v1→v2 cache schema break on first run | High | Low | `normalizeData` migration guard in task 1.10 |
| v1 sessions not renamed before v2 runs | High | Medium | Phase 0 Priority 3 — rename as a first code action |
| Plugin extraction introduces a regression | High | Medium | Copy function bodies verbatim; no refactor during extraction (adopt.md §7.2); field-by-field diff in 1.11 |
| Countdown ANSI offset breaks after render changes | Medium | Low | Do not touch rendering helpers or trailing lines (adopt.md §8.4 #3) |
| Plugin load failure silently skipped | Medium | Medium | Explicit error logging — task 1.9 |
| Empty `subscriptions.json` renders nothing with no hint | High | Low | Startup guard — task 1.8 |
| Deleting `scraper.js` too early | Medium | High | Last action of Phase 4; after all plugins verified |
| Scope creep (Claude API, Max, Pro+ during v2) | Medium | High | Hard stop at the 4 v2 plugins (adopt.md §6.7); anything else is v3 |

---

## 13. LIVING DOCUMENT PRACTICES

1. **Implementation progress is logged in [docs/implementation-log.md](implementation-log.md).** Append an entry for every task completed or deviation taken. This file stays a plan; the log stays a history.
2. **Update, don't delete.** Strike outdated decisions with ~~strikethrough~~; add the replacement below with a date.
3. **Log every ADR.** This doc starts with 8; add one for every non-trivial decision that survives a week.
4. **Review at each phase exit.** Does reality still match the plan? Update the §0 changelog and write a summary entry in the implementation log.
5. **Move open questions to ADRs when resolved.** §11 shrinks as §2.7 grows.

---

> **This blueprint was generated from:** [docs/adopt.md](adopt.md) dated 2026-04-19
> **Generated by:** Claude Opus 4.7
> **Review status:** Pending owner review
> **⚠️ No blueprint survives first contact with code unchanged. Adapt freely. The value is in the thinking, not the plan.**
