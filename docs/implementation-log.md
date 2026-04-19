# IMPLEMENTATION LOG — FDCDash v2

> Purpose: compact append-only record of implemented work tied to [docs/build.md](build.md).
>
> Convention: append entries at the bottom; oldest first, newest last.
>
> Instruction for LLMs: keep this file compact. Do not write long narratives. Keep each entry to short flat bullets only. Prefer one line each for `Task`, `Status`, `Done`, `Deviations`, `Files`, and `Next`. Only include important discoveries. If there are no deviations, write `Deviations: none`.
>
> Template:
> ```
> ## LOG-NNN — YYYY-MM-DD — <headline>
> - Task: <phase / task>
> - Status: Done / Partial / Blocked / Reverted
> - Done: <very short summary>
> - Deviations: none / <very short note>
> - Files: <comma-separated paths>
> - Next: <task id or review>
> ```

---

## LOG-001 — 2026-04-19 — Initial log created
- Task: Pre-Phase 0 (documentation)
- Status: Done
- Done: Created `docs/implementation-log.md` and linked it from `docs/build.md`.
- Deviations: none
- Files: `docs/implementation-log.md`, `docs/build.md`
- Next: Phase 0 — Priority 1 (`.gitignore`)

---

## LOG-002 — 2026-04-19 — Phase 0 pre-flight cleanup
- Task: Phase 0 — Priorities 1, 2, 3
- Status: Done
- Done: Added `.env` to `.gitignore`, removed `fdcdashweb`, deleted `server.js`, updated `README.md`, renamed session files to `*-pro.json`.
- Deviations: `docs/adopt.md` changelog not updated; git-history check skipped per owner confirmation.
- Files: `.gitignore`, `package.json`, `README.md`, `server.js`, `sessions/claude-pro.json`, `sessions/cursor-pro.json`, `sessions/copilot-pro.json`
- Next: Phase 1 — Task 1.1 (`lib/browser.js`)

---

## LOG-003 — 2026-04-19 — Shared browser helpers extracted
- Task: Phase 1 — Task 1.1 (`lib/browser.js`)
- Status: Done
- Done: Extracted shared Playwright helpers to `lib/browser.js`; updated `scraper.js` and `login.js` to use them and the renamed session files.
- Deviations: included minimal Phase 0 follow-through so runtime matched renamed sessions.
- Files: `lib/browser.js`, `scraper.js`, `login.js`
- Next: Phase 1 — Task 1.2 (plugin contract)

---

## LOG-004 — 2026-04-19 — Plugin contract defined
- Task: Phase 1 — Task 1.2
- Status: Done
- Done: Created first plugin file and documented contract fields `id`, `name`, `sessionFile`, `loginUrl`, `scrape`, `render`, `paceRows`.
- Deviations: contract was added as a placeholder in `plugins/claude-pro.js` before real extraction.
- Files: `plugins/claude-pro.js`
- Next: Phase 1 — Task 1.3 (`plugins/claude-pro.js`)

---

## LOG-005 — 2026-04-19 — Claude plugin extracted
- Task: Phase 1 — Task 1.3 (`plugins/claude-pro.js`)
- Status: Done
- Done: Copied Claude scrape logic into plugin form and preserved `null` initialization for `session_pct` and `weekly_pct`.
- Deviations: `render()` and `paceRows()` were left for later at this step.
- Files: `plugins/claude-pro.js`, `docs/build.md`
- Next: Phase 1 — Task 1.4 (`plugins/cursor-pro.js`)

---

## LOG-006 — 2026-04-19 — Cursor plugin extracted
- Task: Phase 1 — Task 1.4 (`plugins/cursor-pro.js`)
- Status: Done
- Done: Copied Cursor scrape logic into plugin form, including the two-step flow, wait guard, and 2-second retry.
- Deviations: `scraper.js` kept as fallback; plugin render hooks were deferred at this step.
- Files: `plugins/cursor-pro.js`, `docs/build.md`
- Next: Phase 1 — Task 1.5 (`plugins/copilot-pro.js`)

---

## LOG-007 — 2026-04-19 — Copilot plugin extracted
- Task: Phase 1 — Task 1.5 (`plugins/copilot-pro.js`)
- Status: Done
- Done: Copied Copilot scrape logic into plugin form and added plugin-local `render()` and `paceRows()` needed for the plugin loop.
- Deviations: none
- Files: `plugins/copilot-pro.js`, `docs/build.md`
- Next: Phase 1 — Task 1.6 (`subscriptions.json`)

---

## LOG-008 — 2026-04-19 — Subscriptions seed added
- Task: Phase 1 — Task 1.6 (`subscriptions.json`)
- Status: Done
- Done: Added `subscriptions.json` seeded with `claude-pro`, `cursor-pro`, and `copilot-pro`.
- Deviations: none
- Files: `subscriptions.json`, `docs/build.md`
- Next: Phase 1 — Task 1.7 (`dashboard.js`)

---

## LOG-009 — 2026-04-19 — Dashboard converted to plugin loop
- Task: Phase 1 — Task 1.7 (`dashboard.js`)
- Status: Done
- Done: Replaced hardcoded service wiring with a `subscriptions.json` loader, dynamic plugin imports, parallel plugin scraping, and plugin-driven render/pace hooks.
- Deviations: plugin `render()` and `paceRows()` support landed as part of this step.
- Files: `dashboard.js`, `plugins/claude-pro.js`, `plugins/cursor-pro.js`, `plugins/copilot-pro.js`, `docs/build.md`
- Next: Phase 1 — Task 1.8 (`subscriptions.json` startup guard)

---

## LOG-010 — 2026-04-19 — Startup guard and import-failure logging
- Task: Phase 1 — Tasks 1.8 and 1.9
- Status: Done
- Done: Added onboarding exit for missing/empty `subscriptions.json` and explicit plugin import failure logging.
- Deviations: 1.8 and 1.9 landed together in the same dashboard loader path.
- Files: `dashboard.js`, `docs/build.md`
- Next: Phase 1 — Task 1.10 (`normalizeData` migration)

---

## LOG-011 — 2026-04-19 — v1 cache migration mapping added
- Task: Phase 1 — Task 1.10 (`normalizeData`)
- Status: Done
- Done: Mapped old cache keys `claude`, `cursor`, `copilot` to `claude-pro`, `cursor-pro`, `copilot-pro`.
- Deviations: kept old cache data by mapping forward instead of discarding it.
- Files: `dashboard.js`, `docs/build.md`
- Next: Phase 1 — Task 1.11 (smoke tests)

---

## LOG-012 — 2026-04-19 — Live smoke tests run
- Task: Phase 1 — Task 1.11
- Status: Done
- Done: Ran single-service live dashboard checks for `claude-pro`, `cursor-pro`, and `copilot-pro`; all produced full renders.
- Deviations: used `node dashboard.js --service <id>` instead of `fdcdashfull --service <id>` and did not do a strict saved-output diff.
- Files: `docs/build.md`
- Next: Phase 1 — Task 1.12 (interactive/watch verification)

---

## LOG-013 — 2026-04-19 — Countdown path verified
- Task: Phase 1 — Task 1.12
- Status: Partial
- Done: Verified repeated countdown rendering and confirmed the `\x1b[2A` offset still targets the hint line correctly.
- Deviations: raw `r` / `q` keypress validation could not be fully automated from this shell; full 10-minute watch cycle not observed.
- Files: `docs/build.md`
- Next: Manual TTY check for `r` and `q`

---

## LOG-014 — 2026-04-19 — Log compacted
- Task: Documentation maintenance
- Status: Done
- Done: Rewrote this log into a compact format and instructed future LLMs to keep entries terse.
- Deviations: older verbose entries were condensed by request.
- Files: `docs/implementation-log.md`
- Next: Continue Phase 1 / Phase 2 work

---

## LOG-015 — 2026-04-19 — Phase 1 cleanup: centralize stealth + collapse onboarding branch
- Task: Phase 1 review fixes (pre-Phase 2)
- Status: Done
- Done: Moved `playwright-extra` + stealth plugin registration from each plugin and `scraper.js` into `lib/browser.js`; `withPage` now uses the internal `pwChromium` and no longer takes a chromium arg. Updated all three plugins and `scraper.js` to the new signature. Collapsed the duplicate onboarding-exit branch in `dashboard.js` (both if/else paths were identical). Syntax-checked every modified file.
- Deviations: none
- Files: `lib/browser.js`, `plugins/claude-pro.js`, `plugins/cursor-pro.js`, `plugins/copilot-pro.js`, `scraper.js`, `dashboard.js`
- Next: Phase 2 — Task 2.1 (promote `dashboard-compact.js` to subcommand router)

---

## LOG-016 — 2026-04-19 — Phase 2 subscription lifecycle CLI
- Task: Phase 2 — Tasks 2.1–2.7 (`build.md` §4.2)
- Status: Done
- Done: `dashboard-compact.js` routes `supported`, `list`, `add`, `remove`, `login`; default still injects `--no-models` and calls `runDashboard()`. Added `add.js`, `remove.js` (deletes session file), `lib/subscriptions.js`, `lib/plugin-catalog.js`, `lib/login-flow.js` with `performHeadedLogin` / `runLoginForActiveSubscription`. Plugins gained optional `verifyUrl`. `dashboard.js` exports `runDashboard()` and only auto-runs when executed as primary entry. `login.js` is single-id CLI. `fdcdashfull --service` remains plugin-id-only (comment in `dashboard.js`). Remediation text in `lib/browser.js` updated to `fdcdash login`.
- Deviations: Task 2.8 (full empty→add→login→remove E2E) not run here to avoid mutating local `subscriptions.json` / sessions; manual run recommended.
- Files: `dashboard-compact.js`, `dashboard.js`, `add.js`, `remove.js`, `login.js`, `lib/subscriptions.js`, `lib/plugin-catalog.js`, `lib/login-flow.js`, `lib/browser.js`, `plugins/claude-pro.js`, `plugins/cursor-pro.js`, `plugins/copilot-pro.js`, `docs/implementation-log.md`
- Next: Phase 3 — OpenCode Go spike (3.1)

---

## LOG-017 — 2026-04-19 — `build.md` Phase 2 task table synced
- Task: Documentation (`build.md` §4.2 Phase 2 + §9 items)
- Status: Done
- Done: Set Phase 2 tasks 2.1–2.7 to Done, 2.8 to Partial; marked `remove` session-file and `--service` alias open questions resolved in §9 and launch checklist.
- Deviations: none
- Files: `docs/build.md`, `docs/implementation-log.md`
- Next: Phase 3 — OpenCode Go spike (3.1)

---

## LOG-018 — 2026-04-19 — Phase 2 cleanup: single readline in `add`, drop stale npm script
- Task: Phase 2 review fixes (pre-Phase 3)
- Status: Done
- Done: `add.js` now owns one readline interface and threads `ask` into `performHeadedLogin`, closing in a `finally`; dropped unused (and broken without id) `npm run login` script from `package.json`. Removed now-unused `closeLoginReadline` import from `add.js`.
- Deviations: none
- Files: `add.js`, `package.json`
- Next: Phase 3 — OpenCode Go spike (3.1)

---

## LOG-019 — 2026-04-19 — OpenCode Go spike and approach decided
- Task: Phase 3 — Tasks 3.1 and 3.2
- Status: Done
- Done: Researched OpenCode Go docs and source; confirmed usage lives in the authenticated Zen console and chose a Playwright console scrape over API-key usage endpoints.
- Deviations: used public docs/source audit instead of a signed-in live session because no OpenCode session existed yet.
- Files: `docs/build.md`
- Next: Phase 3 — Task 3.3 (`plugins/opencode-go.js`)

---

## LOG-020 — 2026-04-19 — OpenCode Go plugin added
- Task: Phase 3 — Task 3.3 (`plugins/opencode-go.js`)
- Status: Done
- Done: Added `plugins/opencode-go.js` with three usage bars, three pace rows, console-page scraping logic, and integrated `opencode-go` into `subscriptions.json`.
- Deviations: matched the repo's newer shared-browser/login flow instead of the older Phase 1 assumptions.
- Files: `plugins/opencode-go.js`, `subscriptions.json`, `docs/build.md`
- Next: Phase 3 — Tasks 3.4 and 3.5

---

## LOG-021 — 2026-04-19 — OpenCode Go validation blocked on manual login
- Task: Phase 3 — Tasks 3.4 and 3.5
- Status: Partial
- Done: Verified catalog loading and service routing for `opencode-go`; dashboard now reaches the plugin and correctly requests `fdcdash login opencode-go` when no session exists.
- Deviations: live Go usage validation is blocked until a human completes the OpenCode login flow and opens the Go workspace once.
- Files: `plugins/opencode-go.js`, `docs/build.md`
- Next: Run `fdcdash login opencode-go`, then re-run the live dashboard smoke test

---

## LOG-022 — 2026-04-19 — OpenCode Go login flow hardened
- Task: Phase 3 — login support for 3.5
- Status: Done
- Done: Added a two-step external Chrome login/import flow for `opencode-go` so Google auth can complete outside Playwright and the resulting session can be imported into `sessions/opencode-go.json`.
- Deviations: used a plugin-specific manual Chrome path instead of the standard Playwright-headed login flow because Google blocks the automated sign-in path.
- Files: `lib/browser.js`, `lib/login-flow.js`, `dashboard-compact.js`, `plugins/opencode-go.js`
- Next: Phase 3 — Tasks 3.4 and 3.5 final verification

---

## LOG-023 — 2026-04-19 — OpenCode Go verified live
- Task: Phase 3 — Tasks 3.4 and 3.5
- Status: Done
- Done: Captured `sessions/opencode-go.json`, ran `node dashboard.js --service opencode-go`, and verified live rendering of the 5h, weekly, and monthly bars plus three Pace Preview rows.
- Deviations: temp Chrome profile cleanup during login import is now best-effort because Windows may still hold the directory open briefly.
- Files: `sessions/opencode-go.json`, `lib/login-flow.js`, `docs/build.md`
- Next: Phase 4 — cleanup and cutover

---

## LOG-024 — 2026-04-19 — Phase 4 cleanup started
- Task: Phase 4 — Tasks 4.1–4.3
- Status: Done
- Done: Deleted `scraper.js`, cleaned up `package.json`, ran `npm link`, added `cache.example.json`.
- Deviations: npm unlink skipped (error on first run); `package.json` scripts use `postinstall` instead of `start`.
- Files: `scraper.js`, `package.json`, `cache.example.json`, `docs/build.md`
- Next: Phase 4 — Task 4.5 (README update)

---

## LOG-025 — 2026-04-19 — README updated to v2 CLI
- Task: Phase 4 — Task 4.5
- Status: Done
- Done: Rewrote `README.md` with v2 CLI commands (`fdcdash`, `fdcdashfull`, `fdcdash add`, etc.), removed v1 references.
- Deviations: none
- Files: `README.md`, `docs/build.md`
- Next: review / verification

---

## LOG-026 — 2026-04-19 — Phase 3/4 review fixes
- Task: Phase 3 + 4 review fixes
- Status: Done
- Done: Bumped `package.json` version `1.0.0` → `0.2.0` to match `docs/build.md`; removed unused `askOnce` helper in `lib/login-flow.js`; fixed diff-marker prefixes on LOG-024/LOG-025; moved root-level `BUILDOLD.md`, `V2BUILDOLD.md`, `USAGE_ANALYSIS.md` into `docs/`; deleted stale root `adopt.md` (canonical in `docs/adopt.md`, ~2x larger).
- Deviations: `npm unlink && npm link` (Task 4.3) still not re-verified — global env action deferred to owner.
- Files: `package.json`, `lib/login-flow.js`, `docs/implementation-log.md`, `docs/BUILDOLD.md`, `docs/V2BUILDOLD.md`, `docs/USAGE_ANALYSIS.md`, `adopt.md` (deleted)
- Next: owner runs `npm unlink && npm link`; then v2 is ready

---

## LOG-027 — 2026-04-19 — Launch verification: automated checks passed
- Task: Launch checklist verification
- Status: Partial
- Done: `smoke-lifecycle.mjs` passed (empty→hint, claude-pro live scrape, remove→empty, hint again); partial-failure test confirmed per-plugin error render + clean exit (exit 0); CLI error paths verified (`badcmd`, `remove fake-id`, `login fake-id`); `--cached` renders last good data with inline error for failed plugin; all 13 source files syntax-clean.
- Deviations: Security git-history check N/A (no git repo). TTY interactive mode (`r`/`q`, 10-min watch cycle) still requires manual owner run. `npm unlink && npm link` clean-state verification still owner-side.
- Files: `docs/implementation-log.md`
- Next: Manual TTY check (`r`, `q`, full watch cycle); `npm unlink && npm link`

---

## LOG-028 — 2026-04-19 — v2 launch verification complete
- Task: Launch checklist — final owner checks
- Status: Done
- Done: Owner confirmed TTY interactive mode works (`r` rescrapes, `q` quits, countdown renders cleanly over full watch cycle); `npm unlink && npm link` clean-state install verified.
- Deviations: none
- Files: `docs/implementation-log.md`
- Next: v2 is shippable

---

## LOG-029 — 2026-04-19 — build.md synced to final state
- Task: Documentation sync
- Status: Done
- Done: Ticked all Phase 0 / launch checklist / §11 open-questions items; set §0 Status → Complete; added changelog entry; resolved OpenCode Go auth/DOM/reset-windows open questions with LOG references.
- Deviations: none
- Files: `docs/build.md`
- Next: v2 complete — no planned phases

---

## LOG-027 — 2026-04-19 — Tasks 1.12 and 2.8 closed
- Task: Phase 1 — Task 1.12; Phase 2 — Task 2.8 (`build.md` §4.2, §5.2)
- Status: Done
- Done: Added `dashboard.js --smoke-once` (single render + ~2.6s countdown ticks, exercises `\x1b[2A` without interactive hang). Added `scripts/smoke-lifecycle.mjs` + `npm run smoke:lifecycle` — backs up/restores `subscriptions.json` and `sessions/claude-pro.json`, checks empty hint, claude-only smoke-once, `remove`, hint again. Updated `docs/build.md` task rows and testing table; `r`/`q` still validated via normal TTY run per §5.2 #6.
- Deviations: `fdcdash add` and `fdcdash login claude-pro` not automated (headed browser); owner verifies manually when needed.
- Files: `dashboard.js`, `scripts/smoke-lifecycle.mjs`, `package.json`, `docs/build.md`, `docs/implementation-log.md`
- Next: none (tasks closed)

---

## LOG-028 — 2026-04-19 — Windows EPERM on external-chrome temp profile cleanup
- Task: Bugfix (`fdcdash add` / `fdcdash login` with `manualLogin: 'external-chrome'`)
- Status: Done
- Done: After saving Playwright storage state, the temp `fdcdash-login-*` dir was deleted while detached Chrome still had it open → `EPERM` on Windows. `openManualChrome` now returns the child process; we store `pid` in `.fdcdash-login` state, call `taskkill /PID … /T /F` (Windows) or `SIGTERM` (else) before `rmSync`, with retried `removeProfileDirSafe` and a soft message if the folder stays locked. Replaced mistaken “Go page” prompt with a generic “save session” line.
- Deviations: none
- Files: `lib/login-flow.js`, `docs/implementation-log.md`
- Next: none

---

## LOG-030 — 2026-04-19 — npm `fdcdashboard`, Windows `fdcdashfull`, Pace gaps, GitHub remote
- Task: Distribution + polish (post-v2)
- Status: Done
- Done: **Registry name:** unscoped `fdcdash` rejected (too similar to `docdash`); scoped `@fdcmehic/fdcdash` not used; shipped as **`fdcdashboard@0.2.0`** on npm. **README:** `npm install -g fdcdashboard`; global commands still `fdcdash` / `fdcdashfull`. **`dashboard.js`:** `isDashboardPrimaryEntry()` now uses `realpathSync` + case-insensitive match on Windows so **`fdcdashfull` does not exit silently** when argv path casing/symlinks differ from `import.meta.url`. **Pace Preview:** `{ spacer: true }` rows now emit a **blank line** between subscription groups (`renderPaceRows`). **Git:** `origin` → `https://github.com/fdcmehic/FDC-Dashboard.git`, `main` → `origin/main`.
- Deviations: npm no longer enrolls new TOTP apps (registry policy); publishing relied on existing 2FA / recovery / browser flows.
- Files: `package.json`, `package-lock.json`, `README.md`, `dashboard.js`, `docs/implementation-log.md`
- Next: none
