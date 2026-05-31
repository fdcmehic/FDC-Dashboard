import { withPage } from '../lib/browser.js';

export default {
  id: 'copilot-pro',
  name: 'Copilot Pro',
  sessionFile: 'copilot-pro.json',
  loginUrl: 'https://github.com/login',
  verifyUrl: 'https://github.com/settings/billing/summary',
  loginHint: 'Log in to GitHub, stay on the billing page, then press Enter',
  manualLogin: 'external-chrome',
  async scrape() {
    return withPage('copilot-pro.json', 'Copilot', async (page, ensureAuth) => {
      await page.goto('https://github.com/settings/billing/premium_requests_usage', {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      // GitHub's billing page is slow to hydrate; wait until key content is present.
      await page.waitForFunction(
        () => /Usage for .+ Price per premium request/i.test(document.body.innerText),
        { timeout: 20000 }
      ).catch(() => {});
      await page.waitForTimeout(1000);
      await ensureAuth();

      return page.evaluate(() => {
        const out = {
          included_used: 0,
          included_total: 300,
          resets_date: '—',
          price_per_request: 0.04,
          billing_period: '—',
          models: [],
        };

        // Include ALL text nodes (single-char "0" values matter for billed counts)
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const texts = [];
        let node;
        while ((node = walker.nextNode())) {
          const t = node.textContent.trim();
          if (t) texts.push(t);
        }

        for (let i = 0; i < texts.length; i++) {
          const t = texts[i];

          // "33.33" (bare number before "of N included")
          if (/^\d+(?:[.,]\d+)?$/.test(t) && !out.included_used) {
            const window = texts.slice(i + 1, i + 5).join(' ');
            const ofM = window.match(/of\s+(\d+)\s+included/i);
            if (ofM) {
              out.included_used = parseFloat(t.replace(',', '.'));
              out.included_total = parseInt(ofM[1]);
            }
          }

          // "of 300 included" (standalone)
          const ofM = t.match(/of\s+(\d+)\s+included/i);
          if (ofM && !out.included_total) out.included_total = parseInt(ofM[1]);

          // "Monthly limit resets in X days on May 1, 2026."
          const resetsM = t.match(/resets.*?on\s+([A-Za-z]+ \d+,?\s*\d{0,4})/i);
          if (resetsM) out.resets_date = resetsM[1].replace(/,\s*$/, '').trim();

          // "Usage for Apr 1 - Apr 30, 2026. Price per premium request is $0.04."
          const usageM = t.match(/Usage for\s+(.+?)\.\s+Price per premium request is \$([\d.]+)/i);
          if (usageM) {
            out.billing_period = usageM[1].trim();
            out.price_per_request = parseFloat(usageM[2]);
          }
        }

        // Model table: appears after the "Usage for..." description line.
        // Text pattern per row: model_name -> included_count -> [billed_count (may be "0", filtered)] -> $gross -> $billed_amt
        const usageLineIdx = texts.findIndex(t => /Usage for .+ Price per premium request/i.test(t));
        const JUNK = /footer|copyright|©|navigation|skip to|sign in|sign out|search|open menu|settings|billing|\{"/i;
        const HEADER = /^(model|included|billed|gross|amount|requests|billed requests|included requests)$/i;

        if (usageLineIdx >= 0) {
          let i = usageLineIdx + 1;
          while (i < texts.length) {
            const t = texts[i];
            const isModelName = (
              t.length > 3 &&
              /[a-zA-Z]/.test(t) &&
              !/^\$/.test(t) &&
              !/^\d/.test(t) &&
              !JUNK.test(t) &&
              !HEADER.test(t)
            );
            if (isModelName) {
              const entry = { name: t.slice(0, 30), included: 0, billed: 0, gross: 0, billed_amt: 0 };
              let numIdx = 0;
              let dolIdx = 0;
              i++;
              while (i < texts.length) {
                const v = texts[i];
                if (/^\d+(?:[.,]\d+)?$/.test(v)) {
                  if (numIdx === 0) entry.included = parseFloat(v.replace(',', '.'));
                  else if (numIdx === 1) entry.billed = parseFloat(v.replace(',', '.'));
                  numIdx++;
                  i++;
                } else if (/^\$[\d.]+$/.test(v)) {
                  if (dolIdx === 0) entry.gross = parseFloat(v.slice(1));
                  else if (dolIdx === 1) { entry.billed_amt = parseFloat(v.slice(1)); i++; break; }
                  dolIdx++;
                  i++;
                } else if (v.length <= 1) {
                  i++;
                } else {
                  break;
                }
              }
              if (entry.included > 0 || entry.gross > 0) {
                out.models.push(entry);
              }
            } else {
              i++;
            }
          }
        }

        return out;
      });
    });
  },
  render(data = {}, options = {}) {
    const {
      noModels = false,
      helpers: { A, bar, pctColor, hr, daysUntilStr, NEUTRAL_BAR_COLOR },
    } = options;
    const co = {
      included_used: 0,
      included_total: 300,
      resets_date: '—',
      price_per_request: 0.04,
      billing_period: '—',
      models: [],
      ...data,
    };
    const lines = [];
    const push = (...args) => lines.push(args.join(''));

    push(`  ${A.white}${A.bold}◆ Copilot Pro${A.reset}`);
    push(hr());
    if (co.error) {
      push(`  ${A.red}Error: ${co.error}${A.reset}`);
    } else {
      const total = co.included_total || 300;
      const used = co.included_used || 0;
      const ppct = total > 0 ? Math.min(100, Math.round(used / total * 100)) : 0;
      const pc = pctColor(ppct);
      push(
        `  ${A.gray}Requests  ${A.reset}`,
        bar(ppct, NEUTRAL_BAR_COLOR),
        `  ${pc}${A.bold}${String(ppct).padStart(3)}%${A.reset}`,
        `  ${A.dim}${A.gray}${used} of ${total} included${A.reset}`
      );
      push(`  ${A.dim}${A.gray}Resets: ${A.reset}${A.gray}${co.resets_date || '—'}${daysUntilStr(co.resets_date)}${A.reset}`);

      if (!noModels && co.models && co.models.length > 0) {
        push('');
        push(
          `  ${A.dim}${A.gray}`,
          'Model'.padEnd(26),
          'Included'.padStart(10),
          'Billed'.padStart(8),
          'Gross'.padStart(8),
          'Billed$'.padStart(9),
          A.reset
        );
        push(`  ${A.dim}${A.gray}${'·'.repeat(62)}${A.reset}`);
        for (const m of co.models) {
          push(
            `  ${A.gray}${m.name.slice(0, 25).padEnd(26)}`,
            `${String(m.included).padStart(10)}${String(m.billed).padStart(8)}  `,
            `$${String((m.gross || 0).toFixed(2)).padStart(6)}  `,
            `$${String((m.billed_amt || 0).toFixed(2)).padStart(7)}${A.reset}`
          );
        }
      }
    }
    push('');
    return lines;
  },
  paceRows(data = {}, options = {}) {
    const {
      helpers: { parseDashboardDate, parseBillingStart, cycleElapsedPct, formatResetValue },
    } = options;
    const co = {
      included_used: 0,
      included_total: 300,
      resets_date: '—',
      billing_period: '—',
      ...data,
    };

    if (co.error) return [];

    const end = parseDashboardDate(co.resets_date);
    const start = parseBillingStart(co.billing_period, co.resets_date);
    const elapsedPct = cycleElapsedPct(start, end);
    const usedPct = co.included_total > 0
      ? Math.round((co.included_used || 0) / co.included_total * 100)
      : 0;
    if (elapsedPct === null) return [];

    return [{
      label: 'Copilot',
      usedPct,
      elapsedPct,
      barWidth: 24,
      resetText: formatResetValue(end),
      primary: true,
    }];
  },
};
