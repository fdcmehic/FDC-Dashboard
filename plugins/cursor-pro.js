import { withPage } from '../lib/browser.js';

export default {
  id: 'cursor-pro',
  name: 'Cursor Pro',
  sessionFile: 'cursor-pro.json',
  loginUrl: 'https://authenticator.cursor.sh/',
  verifyUrl: 'https://www.cursor.com/dashboard',
  loginHint: 'Log in to Cursor, stay on the dashboard, then press Enter',
  manualLogin: 'external-chrome',
  async scrape() {
    return withPage('cursor-pro.json', 'Cursor', async (page, ensureAuth) => {

      // Step 1: quota percentages + reset date
      await page.goto('https://www.cursor.com/dashboard/spending', {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      // Wait for the spending table to hydrate (looks for "Resets on" which only
      // appears once the billing data has loaded — 20s cap + 500ms settle).
      await page.waitForFunction(
        () => /Resets on/i.test(document.body.innerText),
        { timeout: 20000 }
      ).catch(() => {});
      await page.waitForTimeout(500);
      await ensureAuth();

      const out = await page.evaluate(() => {
        const out = {
          total_pct: 0, auto_composer_pct: 0, api_pct: 0, resets_date: '—',
          models: [],
        };
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const texts = [];
        let node;
        while ((node = walker.nextNode())) {
          const t = node.textContent.trim();
          if (t) texts.push(t);
        }
        for (let i = 0; i < texts.length; i++) {
          const t = texts[i];

          if (t === 'Total' && !out.total_pct) {
            for (let j = i + 1; j < Math.min(i + 6, texts.length); j++) {
              if (/^\d+$/.test(texts[j])) { out.total_pct = parseInt(texts[j]); break; }
            }
          }
          if (/^%\s*Auto\s+and/i.test(t) && i > 0) {
            const num = parseInt(texts[i - 1]);
            if (!isNaN(num)) out.auto_composer_pct = num;
          }
          if (/^%\s*API\s+used/i.test(t) && i > 0) {
            const num = parseInt(texts[i - 1]);
            if (!isNaN(num)) out.api_pct = num;
          }
          const comboM = t.match(/(\d+)%\s+Auto\s+and\s+(\d+)%\s+API/i);
          if (comboM) {
            out.auto_composer_pct = parseInt(comboM[1]);
            out.api_pct           = parseInt(comboM[2]);
          }
          if (/^Resets on$/i.test(t) && texts[i + 1]) {
            const m = texts[i + 1].match(/^(.+?)(?:\s*\(|$)/);
            if (m) out.resets_date = m[1].trim();
          }
          if (/^Resets on\s+\S/i.test(t)) {
            const m = t.match(/Resets on\s+(.+?)(?:\s*\(|$)/i);
            if (m) out.resets_date = m[1].trim();
          }
        }
        return out;
      });

      // Step 2: per-model token breakdown from /dashboard/billing
      await page.goto('https://www.cursor.com/dashboard/billing', {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      // Wait for the "Included Usage" table to have actual data rows, not just
      // the section heading — the heading appears before rows finish loading.
      await page.waitForFunction(
        () => {
          const txt = document.body.innerText;
          return txt.includes('Included Usage') && /tokens/i.test(txt);
        },
        { timeout: 20000 }
      ).catch(() => {});
      await page.waitForTimeout(800);

      const modelMap = await page.evaluate(() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const texts = [];
        let node;
        while ((node = walker.nextNode())) {
          const t = node.textContent.trim();
          if (t) texts.push(t);
        }

        // Anchor on "Included Usage" table header: "Item" / "Tokens" / "Usage"
        const hIdx = texts.findIndex((t, i) =>
          /^Item$/i.test(t) &&
          /^Tokens$/i.test(texts[i + 1] || '') &&
          /^Usage$/i.test(texts[i + 2] || '')
        );
        if (hIdx < 0) return {};

        // Each row is exactly 5 text nodes: name | amount | "tokens" | pct | "%"
        // Group header rows ("API", "Auto + Composer") follow the same pattern — skip them.
        const GROUPS = /^(API|Auto \+ Composer)$/i;
        const map = {};

        for (let i = hIdx + 3; i + 4 < texts.length; i += 5) {
          const name      = texts[i];
          const amount    = texts[i + 1];
          const tokWord   = texts[i + 2];
          const pctSign   = texts[i + 4];

          // Stop when we leave the Included Usage section
          if (/^On-Demand/i.test(name)) break;

          // Validate row shape
          if (!/^tokens$/i.test(tokWord) || pctSign !== '%') {
            i -= 4; // step by 1 instead of 5 to resync
            continue;
          }

          if (GROUPS.test(name)) continue; // group totals, not individual models

          // Parse English-locale amounts: "36.1M", "18M", "136.1K", plain numbers
          const mM = amount.match(/^([\d.]+)\s*M$/i);
          const kM = amount.match(/^([\d.]+)\s*K$/i);
          const bM = amount.match(/^([\d.]+)\s*B$/i);
          let tokens = 0;
          if      (mM) tokens = parseFloat(mM[1]) * 1e6;
          else if (kM) tokens = parseFloat(kM[1]) * 1e3;
          else if (bM) tokens = parseFloat(bM[1]) * 1e9;
          else         tokens = parseFloat(amount) || 0;

          if (tokens > 0) map[name] = tokens;
        }

        return map;
      });

      // If table was empty (rows not ready yet), wait a bit longer and retry once
      if (Object.keys(modelMap).length === 0) {
        await page.waitForTimeout(2000);
        const retryMap = await page.evaluate(() => {
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          const texts = [];
          let node;
          while ((node = walker.nextNode())) {
            const t = node.textContent.trim();
            if (t) texts.push(t);
          }
          const hIdx = texts.findIndex((t, i) =>
            /^Item$/i.test(t) &&
            /^Tokens$/i.test(texts[i + 1] || '') &&
            /^Usage$/i.test(texts[i + 2] || '')
          );
          if (hIdx < 0) return {};
          const GROUPS = /^(API|Auto \+ Composer)$/i;
          const map = {};
          for (let i = hIdx + 3; i + 4 < texts.length; i += 5) {
            const name    = texts[i];
            const amount  = texts[i + 1];
            const tokWord = texts[i + 2];
            const pctSign = texts[i + 4];
            if (/^On-Demand/i.test(name)) break;
            if (!/^tokens$/i.test(tokWord) || pctSign !== '%') { i -= 4; continue; }
            if (GROUPS.test(name)) continue;
            const mM = amount.match(/^([\d.]+)\s*M$/i);
            const kM = amount.match(/^([\d.]+)\s*K$/i);
            const bM = amount.match(/^([\d.]+)\s*B$/i);
            let tokens = 0;
            if      (mM) tokens = parseFloat(mM[1]) * 1e6;
            else if (kM) tokens = parseFloat(kM[1]) * 1e3;
            else if (bM) tokens = parseFloat(bM[1]) * 1e9;
            else         tokens = parseFloat(amount) || 0;
            if (tokens > 0) map[name] = tokens;
          }
          return map;
        });
        Object.assign(modelMap, retryMap);
      }

      // Step 3: build models array with group/model structure
      function fmtTokens(n) {
        if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} Mio. tokens`;
        return Math.round(n).toLocaleString('de-DE') + ' tokens';
      }

      const apiModels = [];
      const composerModels = [];
      for (const [name, tokens] of Object.entries(modelMap)) {
        if (/^(auto|composer)/i.test(name)) composerModels.push({ name, tokens });
        else apiModels.push({ name, tokens });
      }
      apiModels.sort((a, b) => b.tokens - a.tokens);
      composerModels.sort((a, b) => b.tokens - a.tokens);

      const apiTotal      = apiModels.reduce((s, m) => s + m.tokens, 0);
      const composerTotal = composerModels.reduce((s, m) => s + m.tokens, 0);

      if (apiModels.length > 0) {
        out.models.push({ type: 'group', name: 'API', tokens: fmtTokens(apiTotal), usage: `${out.api_pct}%` });
        for (const m of apiModels) {
          const pct = apiTotal > 0 ? ((m.tokens / apiTotal) * out.api_pct).toFixed(1) : '0.0';
          out.models.push({ type: 'model', name: m.name, tokens: fmtTokens(m.tokens), usage: `${pct}%` });
        }
      }
      if (composerModels.length > 0) {
        out.models.push({ type: 'group', name: 'Auto + Composer', tokens: fmtTokens(composerTotal), usage: `${out.auto_composer_pct}%` });
        for (const m of composerModels) {
          const pct = composerTotal > 0 ? ((m.tokens / composerTotal) * out.auto_composer_pct).toFixed(1) : '0.0';
          out.models.push({ type: 'model', name: m.name, tokens: fmtTokens(m.tokens), usage: `${pct}%` });
        }
      }

      return out;
    });
  },
  render(data = {}, options = {}) {
    const {
      noModels = false,
      helpers: { A, bar, pctColor, hr, daysUntilStr, NEUTRAL_BAR_COLOR },
    } = options;
    const cu = {
      total_pct: 0,
      auto_composer_pct: 0,
      api_pct: 0,
      resets_date: '—',
      models: [],
      ...data,
    };
    const lines = [];
    const push = (...args) => lines.push(args.join(''));

    push(`  ${A.white}${A.bold}◆ Cursor Pro${A.reset}`);
    push(hr());
    if (cu.error) {
      push(`  ${A.red}Error: ${cu.error}${A.reset}`);
    } else {
      const tc = pctColor(cu.total_pct);
      const ac = pctColor(cu.auto_composer_pct);
      const xc = pctColor(cu.api_pct);
      push(
        `  ${A.gray}Total     ${A.reset}`,
        bar(cu.total_pct, NEUTRAL_BAR_COLOR),
        `  ${tc}${A.bold}${String(cu.total_pct).padStart(3)}%${A.reset}`
      );
      push(
        `  ${A.gray}Auto+Comp ${A.reset}`,
        bar(cu.auto_composer_pct, NEUTRAL_BAR_COLOR),
        `  ${ac}${A.bold}${String(cu.auto_composer_pct).padStart(3)}%${A.reset}`,
        `  ${A.dim}${A.gray}Auto & Composer models${A.reset}`
      );
      push(
        `  ${A.gray}API quota ${A.reset}`,
        bar(cu.api_pct, NEUTRAL_BAR_COLOR),
        `  ${xc}${A.bold}${String(cu.api_pct).padStart(3)}%${A.reset}`,
        `  ${A.dim}${A.gray}other models ($20 included)${A.reset}`
      );
      push(`  ${A.dim}${A.gray}Resets on: ${A.reset}${A.gray}${cu.resets_date || '—'}${daysUntilStr(cu.resets_date)}${A.reset}`);

      if (!noModels && cu.models && cu.models.length > 0) {
        push('');
        push(
          `  ${A.dim}${A.gray}`,
          'Model'.padEnd(30),
          'Tokens'.padStart(22),
          'Usage'.padStart(9),
          A.reset
        );
        push(`  ${A.dim}${A.gray}${'·'.repeat(61)}${A.reset}`);
        for (const m of cu.models) {
          if (m.type === 'group') {
            push(
              `  ${A.white}${A.bold}${m.name.slice(0, 29).padEnd(30)}`,
              `${String(m.tokens || '—').padStart(22)}`,
              `${String(m.usage || '—').padStart(9)}${A.reset}`
            );
          } else {
            push(
              `    ${A.gray}${m.name.slice(0, 27).padEnd(28)}`,
              `${String(m.tokens || '—').padStart(22)}`,
              `${String(m.usage || '—').padStart(9)}${A.reset}`
            );
          }
        }
      }
    }
    push('');
    return lines;
  },
  paceRows(data = {}, options = {}) {
    const {
      helpers: { parseResetDateLoose, parseDashboardDate, addMonthsClamped, cycleElapsedPct, formatResetValue },
    } = options;
    const cu = {
      auto_composer_pct: 0,
      api_pct: 0,
      resets_date: '—',
      ...data,
    };

    if (cu.error) return [];

    const hasUsage = (cu.auto_composer_pct || 0) > 0 || (cu.api_pct || 0) > 0;
    const parseReset = parseResetDateLoose || parseDashboardDate;
    const end = parseReset(cu.resets_date);
    const start = end ? addMonthsClamped(end, -1) : null;
    let elapsedPct = cycleElapsedPct(start, end);
    let resetText = end ? formatResetValue(end) : '';

    if (elapsedPct === null) {
      if (!hasUsage) return [];
      elapsedPct = 0;
      if (!resetText && cu.resets_date && cu.resets_date !== '—') {
        resetText = String(cu.resets_date).slice(0, 14);
      }
    }

    const base = { elapsedPct, barWidth: 24, resetText, primary: true };

    return [
      { label: 'Cursor A', usedPct: cu.auto_composer_pct || 0, ...base },
      { label: 'Cursor API', usedPct: cu.api_pct || 0, ...base },
    ];
  },
};
