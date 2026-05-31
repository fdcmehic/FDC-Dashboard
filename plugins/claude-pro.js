/**
 * Plugin contract for FDCDash v2.
 *
 * Every plugin module in `plugins/` exports a default object with this shape:
 * - `id`: canonical plugin id used in CLI args, `subscriptions.json`, cache keys,
 *   and the session filename.
 * - `name`: human-readable display name.
 * - `sessionFile`: filename inside `sessions/` for Playwright storage state.
 * - `loginUrl`: URL opened by `fdcdash add` / `fdcdash login`.
 * - `verifyUrl` (optional): page opened after login to confirm auth before saving session.
 * - `scrape(page, ensureAuth)`: returns the raw data object for this service.
 * - `render(data, options)`: returns the terminal-render payload used by the
 *   dashboard loop.
 * - `paceRows(data, options)`: returns zero or more Pace Preview rows for this plugin.
 *
 * Task 1.2 defines the contract only. Task 1.3 fills in the real Claude scraper
 * and render implementation without changing the scraper logic.
 */

import { withPage } from '../lib/browser.js';

export default {
  id: 'claude-pro',
  name: 'Claude Pro',
  sessionFile: 'claude-pro.json',
  loginUrl: 'https://claude.ai/login',
  verifyUrl: 'https://claude.ai/settings/usage',
  loginHint: 'Log in to Claude, stay on the settings/usage page, then press Enter',
  manualLogin: 'external-chrome',
  async scrape() {
    return withPage('claude-pro.json', 'Claude', async (page, ensureAuth) => {
      await page.goto('https://claude.ai/settings/usage', {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });

      // Wait for React to render usage widgets (up to 12s)
      await page.waitForSelector('[role="progressbar"]', { timeout: 12000 }).catch(() => {});
      await page.waitForTimeout(1000);
      await ensureAuth();

      return page.evaluate(() => {
        const out = {
          session_pct: null, session_resets_min: 0,
          weekly_pct: null,  weekly_resets_min: 0, weekly_resets_str: '',
        };

        // ARIA progress bars (page order: bar[0]=session, bar[1]=weekly)
        const bars = Array.from(document.querySelectorAll('[role="progressbar"]'));
        bars.forEach((bar, i) => {
          const val = parseFloat(bar.getAttribute('aria-valuenow') || '0');
          const max = parseFloat(bar.getAttribute('aria-valuemax') || '100');
          const pct = max > 0 ? Math.round((val / max) * 100) : Math.round(val);
          if (i === 0) out.session_pct = pct;
          else if (i === 1) out.weekly_pct = pct;
        });

        // Text scan for fallback + reset times
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const texts = [];
        let node;
        while ((node = walker.nextNode())) {
          const t = node.textContent.trim();
          if (t) texts.push(t);
        }

        for (let i = 0; i < texts.length; i++) {
          const t = texts[i];
          const tl = t.toLowerCase();
          const ctx = texts.slice(Math.max(0, i - 8), i + 8).join(' ').toLowerCase();

          const pctM = t.match(/(\d+)%/);
          if (pctM) {
            const pct = parseInt(pctM[1]);
            if (out.session_pct === null && ctx.includes('session')) out.session_pct = pct;
            else if (out.weekly_pct === null && ctx.includes('week')) out.weekly_pct = pct;
          }

          // "Resets in 4 hr 33 min" or "Resets Thu 9:00 PM"
          if (tl.startsWith('resets') || tl.startsWith('refresh')) {
            const nearby = texts.slice(i, i + 6).join(' ');

            // Countdown format: "4 hr 33 min" / "47 min" / "2h"
            // Require "min" (not just "m") to avoid false-matches like "Monthly"
            let mins = 0;
            const hm = nearby.match(/(\d+)\s*h\w*\s+(\d+)\s*min/i);
            const ho = nearby.match(/(\d+)\s*h(?:r|our)?\b/i);
            const mo = nearby.match(/(\d+)\s*min/i);
            if (hm)       mins = parseInt(hm[1]) * 60 + parseInt(hm[2]);
            else if (ho)  mins = parseInt(ho[1]) * 60;
            else if (mo)  mins = parseInt(mo[1]);

            if (mins > 0) {
              if (!out.session_resets_min) out.session_resets_min = mins;
              else if (!out.weekly_resets_min) out.weekly_resets_min = mins;
            } else {
              // Day/time format: "Resets Thu 9:00 PM" — store raw for display
              const dayTime = t.match(/Resets\s+((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+[\d:]+\s*(?:AM|PM)?)/i);
              if (dayTime && !out.weekly_resets_str) {
                out.weekly_resets_str = dayTime[1].trim();
              }
            }
          }
        }

        out.session_pct = out.session_pct ?? 0;
        out.weekly_pct  = out.weekly_pct  ?? 0;

        return out;
      });
    });
  },
  render(data = {}, options = {}) {
    const {
      helpers: { A, bar, pctColor, hr, fmtMins, formatCountdownFromDate, parseWeekdayReset, NEUTRAL_BAR_COLOR },
    } = options;
    const cl = {
      session_pct: 0,
      session_resets_min: 0,
      weekly_pct: 0,
      weekly_resets_min: 0,
      weekly_resets_str: '',
      ...data,
    };
    const lines = [];
    const push = (...args) => lines.push(args.join(''));

    push(`  ${A.white}${A.bold}◆ Claude Pro${A.reset}`);
    push(hr());
    if (cl.error) {
      push(`  ${A.red}Error: ${cl.error}${A.reset}`);
    } else {
      const sc = pctColor(cl.session_pct);
      const wc = pctColor(cl.weekly_pct);
      push(
        `  ${A.gray}Session ${A.reset}`,
        bar(cl.session_pct, NEUTRAL_BAR_COLOR),
        `  ${sc}${A.bold}${String(cl.session_pct).padStart(3)}%${A.reset}`,
        `  ${A.dim}${A.gray}${cl.session_pct === 0 && !cl.session_resets_min ? 'starts when a message is sent' : 'resets in ' + fmtMins(cl.session_resets_min)}${A.reset}`
      );
      let weeklyEnd = null;
      if (cl.weekly_resets_min > 0) {
        weeklyEnd = new Date(Date.now() + cl.weekly_resets_min * 60000);
      } else if (cl.weekly_resets_str) {
        weeklyEnd = parseWeekdayReset(cl.weekly_resets_str);
      }
      const weeklyReset = weeklyEnd
        ? formatCountdownFromDate(weeklyEnd, 'compact')
        : 'resets in —';
      push(
        `  ${A.gray}Weekly  ${A.reset}`,
        bar(cl.weekly_pct, NEUTRAL_BAR_COLOR),
        `  ${wc}${A.bold}${String(cl.weekly_pct).padStart(3)}%${A.reset}`,
        `  ${A.dim}${A.gray}${weeklyReset}${A.reset}`
      );
    }
    push('');
    return lines;
  },
  paceRows(data = {}, options = {}) {
    const {
      helpers: { parseWeekdayReset, cycleElapsedPct, formatResetValue },
    } = options;
    const cl = {
      session_pct: 0,
      session_resets_min: 0,
      weekly_pct: 0,
      weekly_resets_min: 0,
      weekly_resets_str: '',
      ...data,
    };

    if (cl.error) return [];

    const sessionEnd = cl.session_resets_min > 0
      ? new Date(Date.now() + cl.session_resets_min * 60000)
      : null;
    const sessionStart = sessionEnd ? new Date(sessionEnd.getTime() - 5 * 60 * 60000) : null;
    const rows = [{
      label: 'Claude S',
      usedPct: cl.session_pct || 0,
      elapsedPct: cycleElapsedPct(sessionStart, sessionEnd) ?? 0,
      barWidth: 24,
      resetText: formatResetValue(sessionEnd),
      primary: false,
    }];

    let weeklyEnd = null;
    if (cl.weekly_resets_min > 0) {
      weeklyEnd = new Date(Date.now() + cl.weekly_resets_min * 60000);
    } else if (cl.weekly_resets_str) {
      weeklyEnd = parseWeekdayReset(cl.weekly_resets_str);
    }
    const weeklyStart = weeklyEnd ? new Date(weeklyEnd.getTime() - 7 * 24 * 60 * 60000) : null;
    const weeklyElapsedPct = cycleElapsedPct(weeklyStart, weeklyEnd);
    if (weeklyElapsedPct !== null) {
      rows.push({
        label: 'Claude W',
        usedPct: cl.weekly_pct || 0,
        elapsedPct: weeklyElapsedPct,
        barWidth: 24,
        resetText: formatResetValue(weeklyEnd),
        primary: true,
      });
    }

    return rows;
  },
};
