# Usage Analysis — 17 Apr 2026

Snapshot from the dashboard at 21:50, with projections and plan notes.

## Snapshot

| Service | Usage | Cycle elapsed | Pace |
|---|---|---|---|
| Claude Pro (weekly) | 17% | 15% | On track |
| Cursor Pro | 32% | 26% | Ahead 6% |
| Copilot Pro | 30% (91 of 300 req) | 56%* | Behind 26%* |

*Copilot Pro was subscribed mid-cycle (Apr 16) so elapsed % reflects the billing
cycle position, not actual days of usage. Real usage data is only 2 days old.

## Cursor Pro — clear signal

8 days into the cycle, 32% used. Pace is consistently ahead of elapsed time.

- **Daily burn rate:** ~4% / day
- **Projected end of cycle:** ~120% — hits the limit around day 25
- **Dominant usage:** `auto` model (137.8M tokens, 30% of quota) — agent/Composer sessions
- **Verdict:** will exhaust the quota with ~5 days left in every cycle at this pace.
  Worth investigating whether heavy Composer usage can be reduced, or whether
  a higher Cursor tier is needed.

## Copilot Pro — too early to call

Only 2 days of real usage (subscribed Apr 16, landed mid-cycle with a full allocation).
The initial 2 days showed ~44 requests/day which would extrapolate to ~1,300/month,
but this is artificially high — landing mid-cycle with unused allocation inflates
early usage.

Realistic steady-state projection assuming equal usage across all three plans: **300–500 requests/month**.

| Scenario | Monthly requests | vs 300 limit | Overage cost | Pro+ ($39) worth it? |
|---|---|---|---|---|
| Heavy pace (2-day sample) | ~1,300 | +1,000 | ~$40 | Yes — cheaper than overage |
| Realistic equal-use | ~300–500 | +0 to +200 | $0–8 | No — $29 gap too large |

**Verdict:** wait for the full May cycle (resets May 1) before deciding on Pro+.
That will be the first clean month of data.

## Claude Pro — no concerns

17% used at 15% of the weekly cycle. Fully on track. Projected end of week: ~34%.

## Plan decision summary

| Service | Current plan | Monthly cost | Status | Action |
|---|---|---|---|---|
| Claude Pro | Pro | $20 | Healthy | None |
| Cursor Pro | Pro | $20 | Overrunning | Monitor; consider higher tier if pace holds |
| Copilot Pro | Pro | $10 | Unknown (2 days) | Wait for May cycle before deciding |

## Notes

- Copilot Pro+ is $39/mo (1,500 requests). Only worth it if monthly usage
  consistently exceeds ~1,000 requests, at which point overage charges
  ($0.04/req) would exceed the $29 plan difference.
- Cursor Pro+ (higher limits, same page structure) may be relevant if the
  ~120% monthly projection holds across multiple cycles.
- Revisit this analysis after May 1 when the first full Copilot cycle completes
  and after May 10 when the current Cursor cycle closes.
