import { withPage } from '../lib/browser.js';

const AUTH_URL = 'https://opencode.ai/auth';

function parseResetMinutes(text = '') {
  const lower = text.toLowerCase();
  if (!lower) return 0;
  if (/few seconds/.test(lower)) return 1;

  let mins = 0;
  const dayMatch = lower.match(/(\d+)\s+day/);
  const hourMatch = lower.match(/(\d+)\s+hour/);
  const minuteMatch = lower.match(/(\d+)\s+minute/);

  if (dayMatch) mins += parseInt(dayMatch[1], 10) * 24 * 60;
  if (hourMatch) mins += parseInt(hourMatch[1], 10) * 60;
  if (minuteMatch) mins += parseInt(minuteMatch[1], 10);

  return mins;
}

async function ensureOpenCodeAuthenticated(page) {
  const url = page.url();
  const title = await page.title().catch(() => '');
  const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
  const fingerprint = `${title}\n${bodyText}`;

  if (/continue with github|continue with google|openauth/i.test(fingerprint) || /\/auth(?:[/?#]|$)/i.test(url)) {
    throw new Error('OpenCode Go session expired. Re-run login for opencode-go.');
  }
}

async function resolveGoUrl(page) {
  return page.evaluate(() => {
    const hrefs = Array.from(document.querySelectorAll('a[href]')).map((el) => el.href);
    const goHref = hrefs.find((href) => /\/workspace\/[^/?#]+\/go(?:[/?#]|$)/.test(href));
    if (goHref) return goHref;

    const workspaceHref = hrefs.find((href) => /\/workspace\/[^/?#]+(?:[/?#]|$)/.test(href));
    const workspaceMatch = workspaceHref?.match(/\/workspace\/([^/?#]+)/);
    if (workspaceMatch) {
      return `https://opencode.ai/workspace/${workspaceMatch[1]}/go`;
    }

    return null;
  });
}

async function hasOpenCodeGoAccess(page) {
  const goUrl = await resolveGoUrl(page);
  if (!goUrl) return false;

  await page.goto(goUrl, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  }).catch(() => {});
  await page.waitForTimeout(1000);

  const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
  if (/continue with github|continue with google|openauth/i.test(bodyText)) return false;
  return /rolling usage|weekly usage|monthly usage|resets in/i.test(bodyText)
    || (await page.locator('[data-slot="usage-item"]').count().catch(() => 0)) >= 3;
}

export default {
  id: 'opencode-go',
  name: 'OpenCode Go',
  sessionFile: 'opencode-go.json',
  loginUrl: AUTH_URL,
  verifyUrl: AUTH_URL,
  loginHint: 'Log in to OpenCode, open your Go workspace page once, then press Enter here',
  manualLogin: 'external-chrome',
  verifySession: hasOpenCodeGoAccess,
  async scrape() {
    return withPage('opencode-go.json', 'OpenCode Go', async (page) => {
      await page.goto(AUTH_URL, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await page.waitForTimeout(1500);
      await ensureOpenCodeAuthenticated(page);

      const goUrl = await resolveGoUrl(page);
      if (!goUrl) {
        throw new Error('Could not locate the OpenCode Go workspace page. Open the Go console once, then re-run login.');
      }

      await page.goto(goUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      await page.waitForFunction(
        () => document.querySelectorAll('[data-slot="usage-item"]').length >= 3,
        { timeout: 20000 },
      ).catch(() => {});
      await page.waitForTimeout(1000);
      await ensureOpenCodeAuthenticated(page);

      const data = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('[data-slot="usage-item"]'));
        const readItem = (item) => ({
          label: item.querySelector('[data-slot="usage-label"]')?.textContent?.trim() || '',
          value: item.querySelector('[data-slot="usage-value"]')?.textContent?.trim() || '0',
          resetText: item.querySelector('[data-slot="reset-time"]')?.textContent?.trim() || '',
        });

        return {
          items: items.map(readItem),
          useBalance: !!document.querySelector('[data-slot="setting-row"] input[type="checkbox"]:checked'),
        };
      });

      if (!data.items || data.items.length < 3) {
        throw new Error('OpenCode Go usage widgets did not load.');
      }

      const rolling = data.items[0];
      const weekly = data.items[1];
      const monthly = data.items[2];

      return {
        rolling_pct: parseInt(rolling.value, 10) || 0,
        rolling_resets_min: parseResetMinutes(rolling.resetText),
        rolling_resets_str: rolling.resetText,
        weekly_pct: parseInt(weekly.value, 10) || 0,
        weekly_resets_min: parseResetMinutes(weekly.resetText),
        weekly_resets_str: weekly.resetText,
        monthly_pct: parseInt(monthly.value, 10) || 0,
        monthly_resets_min: parseResetMinutes(monthly.resetText),
        monthly_resets_str: monthly.resetText,
        use_balance: data.useBalance,
      };
    });
  },
  render(data = {}, options = {}) {
    const {
      helpers: { A, bar, pctColor, hr, fmtMins, NEUTRAL_BAR_COLOR },
    } = options;
    const go = {
      rolling_pct: 0,
      rolling_resets_min: 0,
      rolling_resets_str: '',
      weekly_pct: 0,
      weekly_resets_min: 0,
      weekly_resets_str: '',
      monthly_pct: 0,
      monthly_resets_min: 0,
      monthly_resets_str: '',
      use_balance: false,
      ...data,
    };
    const lines = [];
    const push = (...args) => lines.push(args.join(''));

    push(`  ${A.white}${A.bold}◆ OpenCode Go${A.reset}`);
    push(hr());
    if (go.error) {
      push(`  ${A.red}Error: ${go.error}${A.reset}`);
    } else {
      const rp = pctColor(go.rolling_pct);
      const wp = pctColor(go.weekly_pct);
      const mp = pctColor(go.monthly_pct);

      const fmtLargeMins = (mins) => {
        if (!mins || mins < 60) return '—';
        if (mins < 1440) return `resets in ${fmtMins(mins)}`;
        const days = Math.floor(mins / 1440);
        const remain = mins % 1440;
        if (remain < 60) return `resets in ${days}d`;
        const hours = Math.floor(remain / 60);
        return `resets in ${days}d ${hours}h`;
      };

      push(
        `  ${A.gray}5h limit  ${A.reset}`,
        bar(go.rolling_pct, NEUTRAL_BAR_COLOR),
        `  ${rp}${A.bold}${String(go.rolling_pct).padStart(3)}%${A.reset}`,
        `  ${A.dim}${A.gray}resets in ${fmtMins(go.rolling_resets_min)}${A.reset}`,
      );
      push(
        `  ${A.gray}Weekly    ${A.reset}`,
        bar(go.weekly_pct, NEUTRAL_BAR_COLOR),
        `  ${wp}${A.bold}${String(go.weekly_pct).padStart(3)}%${A.reset}`,
        `  ${A.dim}${A.gray}${fmtLargeMins(go.weekly_resets_min)}${A.reset}`,
      );
      push(
        `  ${A.gray}Monthly   ${A.reset}`,
        bar(go.monthly_pct, NEUTRAL_BAR_COLOR),
        `  ${mp}${A.bold}${String(go.monthly_pct).padStart(3)}%${A.reset}`,
        `  ${A.dim}${A.gray}${fmtLargeMins(go.monthly_resets_min)}${A.reset}`,
      );
      if (go.use_balance) {
        push(`  ${A.dim}${A.gray}Use balance enabled after limit exhaustion${A.reset}`);
      }
    }
    push('');
    return lines;
  },
  paceRows(data = {}, options = {}) {
    const {
      helpers: { addMonthsClamped, cycleElapsedPct, formatResetValue },
    } = options;
    const go = {
      rolling_pct: 0,
      rolling_resets_min: 0,
      weekly_pct: 0,
      weekly_resets_min: 0,
      monthly_pct: 0,
      monthly_resets_min: 0,
      ...data,
    };

    if (go.error) return [];

    const rows = [];

    const rollingEnd = go.rolling_resets_min > 0 ? new Date(Date.now() + go.rolling_resets_min * 60000) : null;
    const rollingStart = rollingEnd ? new Date(rollingEnd.getTime() - 5 * 60 * 60000) : null;
    const rollingElapsedPct = cycleElapsedPct(rollingStart, rollingEnd);
    if (rollingElapsedPct !== null) {
      rows.push({
        label: 'OC Go 5h',
        usedPct: go.rolling_pct || 0,
        elapsedPct: rollingElapsedPct,
        barWidth: 24,
        resetText: formatResetValue(rollingEnd),
        primary: false,
      });
    }

    const weeklyEnd = go.weekly_resets_min > 0 ? new Date(Date.now() + go.weekly_resets_min * 60000) : null;
    const weeklyStart = weeklyEnd ? new Date(weeklyEnd.getTime() - 7 * 24 * 60 * 60000) : null;
    const weeklyElapsedPct = cycleElapsedPct(weeklyStart, weeklyEnd);
    if (weeklyElapsedPct !== null) {
      rows.push({
        label: 'OC Go W',
        usedPct: go.weekly_pct || 0,
        elapsedPct: weeklyElapsedPct,
        barWidth: 24,
        resetText: formatResetValue(weeklyEnd),
        primary: true,
      });
    }

    const monthlyEnd = go.monthly_resets_min > 0 ? new Date(Date.now() + go.monthly_resets_min * 60000) : null;
    const monthlyStart = monthlyEnd ? addMonthsClamped(monthlyEnd, -1) : null;
    const monthlyElapsedPct = cycleElapsedPct(monthlyStart, monthlyEnd);
    if (monthlyElapsedPct !== null) {
      rows.push({
        label: 'OC Go M',
        usedPct: go.monthly_pct || 0,
        elapsedPct: monthlyElapsedPct,
        barWidth: 24,
        resetText: formatResetValue(monthlyEnd),
        primary: true,
      });
    }

    return rows;
  },
};
