import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import os from 'os';
import path from 'path';
import { withPage } from '../lib/browser.js';

const AUTH_URL = 'https://chatgpt.com/codex/settings/usage';
const CODEX_SESSIONS_DIR = path.join(os.homedir(), '.codex', 'sessions');

function clampPct(pct) {
  if (!Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, pct));
}

function minutesUntilUnixSeconds(seconds) {
  if (!Number.isFinite(seconds)) return 0;
  return Math.max(0, Math.ceil((seconds * 1000 - Date.now()) / 60000));
}

function listSessionFiles(dir = CODEX_SESSIONS_DIR) {
  if (!existsSync(dir)) return [];

  const out = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        const stat = statSync(fullPath);
        out.push({ path: fullPath, mtimeMs: stat.mtimeMs });
      }
    }
  }

  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function readLatestLocalRateLimits() {
  const files = listSessionFiles().slice(0, 50);
  let best = null;

  for (const file of files) {
    const lines = readFileSync(file.path, 'utf8').split(/\r?\n/).filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      let event;
      try {
        event = JSON.parse(lines[i]);
      } catch {
        continue;
      }

      const rateLimits = event?.payload?.rate_limits;
      if (!rateLimits || rateLimits.limit_id !== 'codex') continue;

      const primary = rateLimits.primary || {};
      const secondary = rateLimits.secondary || {};
      const candidate = {
        five_hour_remaining_pct: clampPct(100 - Number(primary.used_percent || 0)),
        five_hour_remaining_explicit: true,
        five_hour_resets_min: minutesUntilUnixSeconds(Number(primary.resets_at || 0)),
        five_hour_resets_str: '',
        weekly_remaining_pct: clampPct(100 - Number(secondary.used_percent || 0)),
        weekly_remaining_explicit: true,
        weekly_resets_min: minutesUntilUnixSeconds(Number(secondary.resets_at || 0)),
        weekly_resets_str: '',
        credits_remaining: rateLimits.credits ?? null,
        buckets: [],
        source: 'codex-local-rate-limits',
        event_timestamp_ms: Date.parse(event.timestamp || 0) || 0,
      };

      if (!best || candidate.event_timestamp_ms > best.event_timestamp_ms) {
        best = candidate;
      }
      break;
    }
  }

  if (!best) return null;
  delete best.event_timestamp_ms;
  return best;
}

function hasUsageValue(data = {}) {
  return Boolean(data?.five_hour_remaining_explicit)
    || Boolean(data?.weekly_remaining_explicit)
    || data?.five_hour_resets_min > 0
    || data?.weekly_resets_min > 0
    || Boolean(data?.five_hour_resets_str)
    || Boolean(data?.weekly_resets_str)
    || data?.credits_remaining !== null
    || (Array.isArray(data?.buckets) && data.buckets.length > 0);
}

function mergeUsageData(primary = {}, fallback = {}) {
  const out = { ...fallback, ...primary };

  if (!primary.five_hour_remaining_explicit && Number.isFinite(fallback.five_hour_remaining_pct)) {
    out.five_hour_remaining_pct = fallback.five_hour_remaining_pct;
    out.five_hour_remaining_explicit = fallback.five_hour_remaining_explicit || false;
  }
  if (!primary.weekly_remaining_explicit && Number.isFinite(fallback.weekly_remaining_pct)) {
    out.weekly_remaining_pct = fallback.weekly_remaining_pct;
    out.weekly_remaining_explicit = fallback.weekly_remaining_explicit || false;
  }

  if (!(primary.five_hour_resets_min > 0) && !primary.five_hour_resets_str) {
    out.five_hour_resets_min = fallback.five_hour_resets_min || 0;
    out.five_hour_resets_str = fallback.five_hour_resets_str || '';
  }
  if (!(primary.weekly_resets_min > 0) && !primary.weekly_resets_str) {
    out.weekly_resets_min = fallback.weekly_resets_min || 0;
    out.weekly_resets_str = fallback.weekly_resets_str || '';
  }

  if (primary.credits_remaining === null && fallback.credits_remaining !== null) {
    out.credits_remaining = fallback.credits_remaining;
  }
  if ((!Array.isArray(primary.buckets) || primary.buckets.length === 0) && Array.isArray(fallback.buckets)) {
    out.buckets = fallback.buckets;
  }

  return out;
}

function parseRelativeMinutes(text = '') {
  const raw = String(text).trim();
  if (/^\d+\s*[DM]$/.test(raw)) return 0;

  const lower = text.toLowerCase();
  if (!lower) return 0;

  // Supports strings like "3h 55m", "5h", "2 days", "1d 4h", "15m".
  let mins = 0;
  const dayMatch = lower.match(/(\d+)\s*d(?:ay)?s?\b/);
  const hourMatch = lower.match(/(\d+)\s*h(?:r|our)?s?\b/);
  const minuteMatch = lower.match(/(\d+)\s*m(?:in|inute)?s?\b/);

  if (dayMatch) mins += parseInt(dayMatch[1], 10) * 24 * 60;
  if (hourMatch) mins += parseInt(hourMatch[1], 10) * 60;
  if (minuteMatch) mins += parseInt(minuteMatch[1], 10);
  return mins;
}

function normalizeResetText(text = '') {
  return text
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

async function ensureCodexAuthenticated(page) {
  const url = page.url();
  const title = await page.title().catch(() => '');
  const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
  const fingerprint = `${title}\n${bodyText}`;

  if (/sign in|log in|continue with google|continue with microsoft/i.test(fingerprint)
    || /\/login\b|\/signin\b|\/auth\b/i.test(url)) {
    throw new Error('Codex Plus session expired. Re-run: fdcdash login codex-plus');
  }
}

async function hasCodexUsageAccess(page) {
  await page.goto(AUTH_URL, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  }).catch(() => {});
  await page.waitForTimeout(1000);
  const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
  return /Usage Dashboard|5-hour usage limit|Weekly usage limit|Credits remaining/i.test(bodyText);
}

function extractRows(lines) {
  const out = {
    five_hour_remaining_pct: 0,
    five_hour_remaining_explicit: false,
    five_hour_resets_min: 0,
    five_hour_resets_str: '',
    weekly_remaining_pct: 0,
    weekly_remaining_explicit: false,
    weekly_resets_min: 0,
    weekly_resets_str: '',
    credits_remaining: null,
    buckets: [],
  };

  const setRemainingPct = (bucket, pct, explicit = false) => {
    if (!Number.isFinite(pct)) return;
    if (bucket === 'five_hour') {
      if (explicit || !out.five_hour_remaining_explicit) {
        out.five_hour_remaining_pct = pct;
        out.five_hour_remaining_explicit = explicit || out.five_hour_remaining_explicit;
      }
    } else if (bucket === 'weekly') {
      if (explicit || !out.weekly_remaining_explicit) {
        out.weekly_remaining_pct = pct;
        out.weekly_remaining_explicit = explicit || out.weekly_remaining_explicit;
      }
    }
  };

  const assignBucket = (bucket, resetText) => {
    const norm = normalizeResetText(resetText);
    const mins = parseRelativeMinutes(norm);
    if (bucket === 'five_hour') {
      if (mins > 0) out.five_hour_resets_min = mins;
      else if (norm) out.five_hour_resets_str = norm;
    } else if (bucket === 'weekly') {
      if (mins > 0) out.weekly_resets_min = mins;
      else if (norm) out.weekly_resets_str = norm;
    }
  };

  const assignInlineResetFromLine = (bucket, line) => {
    const inlineResetMatch = line.match(/(?:reset|resets?|try again at)[:\s-]+(.+)/i);
    if (inlineResetMatch) {
      assignBucket(bucket, inlineResetMatch[1]);
    }
  };

  let activeBucket = null;
  let pendingBucket = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) continue;

    if (/^(?:5h|5[-\s]?hour|rolling)\b/i.test(line) || /5[-\s]?hour usage limit/i.test(line)) {
      activeBucket = 'five_hour';
      pendingBucket = activeBucket;
      const m = line.match(/(\d+(?:\.\d+)?)%\s*(?:remaining|left)?/i);
      if (m) setRemainingPct('five_hour', parseFloat(m[1]), /(?:remaining|left)/i.test(line));
      assignInlineResetFromLine('five_hour', line);
      continue;
    }

    if (/^(?:7d|weekly)\b/i.test(line) || /weekly usage limit/i.test(line)) {
      activeBucket = 'weekly';
      pendingBucket = activeBucket;
      const m = line.match(/(\d+(?:\.\d+)?)%\s*(?:remaining|left)?/i);
      if (m) setRemainingPct('weekly', parseFloat(m[1]), /(?:remaining|left)/i.test(line));
      assignInlineResetFromLine('weekly', line);
      continue;
    }

    const pctOnlyMatch = line.match(/^(\d+(?:\.\d+)?)%\s*(?:remaining|left)?$/i);
    if (pctOnlyMatch && pendingBucket) {
      const pct = parseFloat(pctOnlyMatch[1]);
      setRemainingPct(pendingBucket, pct, /(?:remaining|left)/i.test(line));
      continue;
    }

    const standaloneResetMins = parseRelativeMinutes(line);
    if (standaloneResetMins > 0 && pendingBucket) {
      assignBucket(pendingBucket, line);
      pendingBucket = null;
      continue;
    }

    const standaloneClockMatch = line.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (standaloneClockMatch && pendingBucket) {
      assignBucket(pendingBucket, line);
      pendingBucket = null;
      continue;
    }

    const creditsMatch = line.match(/credits remaining[:\s]+(\d+(?:\.\d+)?)/i);
    if (creditsMatch) {
      out.credits_remaining = parseFloat(creditsMatch[1]);
    }

    const resetMatch = line.match(/(?:reset|resets?|try again at)[:\s-]+(.+)/i);
    if (resetMatch) {
      assignBucket(activeBucket || 'weekly', resetMatch[1]);
      pendingBucket = null;
      continue;
    }

    const remainingMatch = line.match(/^(.*?):\s*(\d+(?:\.\d+)?)%\s*(?:remaining|left)\b/i);
    if (remainingMatch) {
      const label = remainingMatch[1].trim();
      const pct = parseFloat(remainingMatch[2]);

      if (/5[-\s]?hour/i.test(label)) {
        setRemainingPct('five_hour', pct, true);
        activeBucket = 'five_hour';
        pendingBucket = null;
        continue;
      }
      if (/weekly/i.test(label)) {
        setRemainingPct('weekly', pct, true);
        activeBucket = 'weekly';
        pendingBucket = null;
        continue;
      }

      if (!/credits remaining/i.test(label)) {
        out.buckets.push({ name: label, remaining_pct: pct });
      }
      continue;
    }

    // Codex Web often includes a small bucket breakdown with labels like:
    // "GPT-5.3-Codex-Spark weekly: 100% remaining"
    const bucketMatch = line.match(/^(.+?):\s*(\d+(?:\.\d+)?)%\s*(?:remaining|left)\b/i);
    if (bucketMatch && !/balance/i.test(bucketMatch[1])) {
      const name = bucketMatch[1].trim();
      const pct = parseFloat(bucketMatch[2]);
      if (!/5[-\s]?hour/i.test(name) && !/weekly/i.test(name) && !/credits remaining/i.test(name)) {
        out.buckets.push({ name, remaining_pct: pct });
      }
    }
  }

  return out;
}

function extractUsageSummary(text = '') {
  const out = {
    five_hour_remaining_pct: 0,
    five_hour_remaining_explicit: false,
    five_hour_resets_min: 0,
    five_hour_resets_str: '',
    weekly_remaining_pct: 0,
    weekly_remaining_explicit: false,
    weekly_resets_min: 0,
    weekly_resets_str: '',
    credits_remaining: null,
  };

  const normalized = String(text || '').replace(/\r/g, '');
  const parseBucketSection = (section, key) => {
    if (!section) return;

    const pctMatch = section.match(/(\d+(?:\.\d+)?)%\s*(remaining|left|used)?/i);
    const resetMatch = section.match(/Resets?\s+([^\n]+)/i);
    if (!pctMatch) return;

    const value = parseFloat(pctMatch[1]);
    const qualifier = (pctMatch[2] || 'remaining').toLowerCase();
    const reset = normalizeResetText(resetMatch?.[1] || '');
    const remaining = qualifier === 'used' ? 100 - value : value;

    out[`${key}_remaining_pct`] = clampPct(remaining);
    out[`${key}_remaining_explicit`] = true;
    out[`${key}_resets_str`] = reset;
    out[`${key}_resets_min`] = parseRelativeMinutes(reset);
    if (out[`${key}_resets_min`] > 0) out[`${key}_resets_str`] = '';
  };

  const fiveHourSection = normalized.match(/5\s*hour usage limit([\s\S]*?)Weekly usage limit/i)?.[1] || '';
  const weeklySection = normalized.match(/Weekly usage limit([\s\S]*?)(?:Credits remaining|Usage breakdown|$)/i)?.[1] || '';

  parseBucketSection(fiveHourSection, 'five_hour');
  parseBucketSection(weeklySection, 'weekly');

  const creditsMatch = normalized.match(/Credits remaining[\s\S]{0,80}?(\d+(?:\.\d+)?)/i);
  if (creditsMatch) out.credits_remaining = parseFloat(creditsMatch[1]);

  return out;
}

function resolveEndDate(parseDashboardDate, resetStr, resetMin) {
  if (resetMin > 0) return new Date(Date.now() + resetMin * 60000);
  if (resetStr) {
    const norm = normalizeResetText(resetStr);
    const clockMatch = norm.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (clockMatch) {
      const now = new Date();
      const d = new Date(now);
      let hour = parseInt(clockMatch[1], 10);
      const minute = parseInt(clockMatch[2], 10);
      const meridiem = clockMatch[3].toUpperCase();
      if (meridiem === 'PM' && hour < 12) hour += 12;
      if (meridiem === 'AM' && hour === 12) hour = 0;
      d.setSeconds(0, 0);
      d.setHours(hour, minute, 0, 0);
      if (d <= now) d.setDate(d.getDate() + 1);
      return d;
    }
    return parseDashboardDate(norm);
  }
  return null;
}

export default {
  id: 'codex-plus',
  name: 'Codex Plus',
  sessionFile: 'codex-plus.json',
  loginUrl: AUTH_URL,
  verifyUrl: AUTH_URL,
  loginHint: 'Log in to ChatGPT, open Codex Settings > Usage Dashboard, then press Enter',
  manualLogin: 'external-chrome',
  skipVerifyOnManualLogin: true,
  verifySession: hasCodexUsageAccess,
  async scrape() {
    const localRateLimits = readLatestLocalRateLimits();

    try {
      const liveData = await withPage('codex-plus.json', 'Codex Plus', async (page, ensureAuth) => {
        await page.goto(AUTH_URL, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
        await page.waitForFunction(
          () => /Usage Dashboard|5-hour usage limit|Weekly usage limit|Credits remaining/i.test(document.body.innerText),
          { timeout: 20000 }
        ).catch(() => {});
        await page.waitForTimeout(1000);
        await ensureAuth();

        return page.evaluate(() => {
          const text = document.querySelector('main')?.innerText || document.body.innerText || '';
          const lines = text.split(/\n+/).map(s => s.trim()).filter(Boolean);
          return { text, lines };
        }).then(({ text, lines }) => mergeUsageData(extractUsageSummary(text), extractRows(lines)));
      });

      if (localRateLimits && hasUsageValue(localRateLimits)) {
        return {
          ...mergeUsageData(liveData, localRateLimits),
          source: 'codex-live-dashboard',
        };
      }

      return {
        ...liveData,
        source: 'codex-live-dashboard',
      };
    } catch (error) {
      if (localRateLimits && hasUsageValue(localRateLimits)) {
        return localRateLimits;
      }
      throw error;
    }
  },
  render(data = {}, options = {}) {
    const {
      helpers: { A, bar, pctColor, hr, fmtMins, daysUntilStr, formatCountdownFromDate, NEUTRAL_BAR_COLOR, parseDashboardDate },
    } = options;
    const cx = {
      five_hour_remaining_pct: 0,
      five_hour_resets_min: 0,
      five_hour_resets_str: '',
      weekly_remaining_pct: 0,
      weekly_resets_min: 0,
      weekly_resets_str: '',
      credits_remaining: null,
      buckets: [],
      ...data,
    };

    const lines = [];
    const push = (...args) => lines.push(args.join(''));

    push(`  ${A.white}${A.bold}◆ Codex Plus${A.reset}`);
    push(hr());
    if (cx.error) {
      push(`  ${A.red}Error: ${cx.error}${A.reset}`);
      push('');
      return lines;
    }

    const fiveHourUsedPct = Math.max(0, Math.min(100, 100 - (cx.five_hour_remaining_pct || 0)));
    const weeklyUsedPct = Math.max(0, Math.min(100, 100 - (cx.weekly_remaining_pct || 0)));
    const fiveHourColor = pctColor(fiveHourUsedPct);
    const weeklyColor = pctColor(weeklyUsedPct);

    const fiveHourEnd = resolveEndDate(parseDashboardDate, cx.five_hour_resets_str, cx.five_hour_resets_min);
    const fiveHourReset = fiveHourEnd
      ? `resets in ${fmtMins(Math.ceil((fiveHourEnd.getTime() - Date.now()) / 60000))}`
      : 'reset timing not shown';

    const weeklyEnd = resolveEndDate(parseDashboardDate, cx.weekly_resets_str, cx.weekly_resets_min);
    const weeklyReset = weeklyEnd
      ? formatCountdownFromDate(weeklyEnd, 'compact')
      : 'reset timing not shown';

    push(
      `  ${A.gray}Session   ${A.reset}`,
      bar(fiveHourUsedPct, NEUTRAL_BAR_COLOR),
      `  ${fiveHourColor}${A.bold}${String(fiveHourUsedPct).padStart(3)}%${A.reset}`,
      `  ${A.dim}${A.gray}${fiveHourReset}${A.reset}`,
    );
    push(
      `  ${A.gray}Weekly    ${A.reset}`,
      bar(weeklyUsedPct, NEUTRAL_BAR_COLOR),
      `  ${weeklyColor}${A.bold}${String(weeklyUsedPct).padStart(3)}%${A.reset}`,
      `  ${A.dim}${A.gray}${weeklyReset}${A.reset}`,
    );

    if (cx.credits_remaining !== null) {
      push(`  ${A.dim}${A.gray}Credits remaining: ${cx.credits_remaining}${A.reset}`);
    }

    if (cx.buckets && cx.buckets.length > 0) {
      push('');
      push(
        `  ${A.dim}${A.gray}`,
        'Bucket'.padEnd(34),
        'Remaining'.padStart(12),
        A.reset
      );
      push(`  ${A.dim}${A.gray}${'·'.repeat(48)}${A.reset}`);
      for (const bucket of cx.buckets) {
        push(
          `  ${A.gray}${bucket.name.slice(0, 33).padEnd(34)}${A.reset}`,
          `${String(bucket.remaining_pct).padStart(11)}%${A.reset}`
        );
      }
    }

    push('');
    return lines;
  },
  paceRows(data = {}, options = {}) {
    const {
      helpers: { parseDashboardDate, cycleElapsedPct, formatResetValue },
    } = options;
    const cx = {
      five_hour_remaining_pct: 0,
      five_hour_resets_min: 0,
      five_hour_resets_str: '',
      weekly_remaining_pct: 0,
      weekly_resets_min: 0,
      weekly_resets_str: '',
      ...data,
    };

    if (cx.error) return [];

    const rows = [];

    const fiveHourUsedPct = Math.round(100 - (cx.five_hour_remaining_pct || 0));
    const fiveHourEnd = resolveEndDate(parseDashboardDate, cx.five_hour_resets_str, cx.five_hour_resets_min);
    const fiveHourStart = fiveHourEnd ? new Date(fiveHourEnd.getTime() - 5 * 60 * 60000) : null;
    const fiveHourElapsed = cycleElapsedPct(fiveHourStart, fiveHourEnd);
    const fiveHourCyclePct = (fiveHourElapsed === null || (fiveHourElapsed === 0 && fiveHourUsedPct > 0))
      ? fiveHourUsedPct
      : fiveHourElapsed;
    if (fiveHourCyclePct !== null) {
      rows.push({
        label: 'Codex S',
        usedPct: fiveHourUsedPct,
        elapsedPct: fiveHourCyclePct,
        barWidth: 24,
        resetText: formatResetValue(fiveHourEnd),
        primary: false,
      });
    }

    const weeklyUsedPct = Math.round(100 - (cx.weekly_remaining_pct || 0));
    const weeklyEnd = resolveEndDate(parseDashboardDate, cx.weekly_resets_str, cx.weekly_resets_min);
    const weeklyStart = weeklyEnd ? new Date(weeklyEnd.getTime() - 7 * 24 * 60 * 60000) : null;
    const weeklyElapsed = cycleElapsedPct(weeklyStart, weeklyEnd);
    const weeklyCyclePct = (weeklyElapsed === null || (weeklyElapsed === 0 && weeklyUsedPct > 0))
      ? weeklyUsedPct
      : weeklyElapsed;
    if (weeklyCyclePct !== null) {
      rows.push({
        label: 'Codex W',
        usedPct: weeklyUsedPct,
        elapsedPct: weeklyCyclePct,
        barWidth: 24,
        resetText: formatResetValue(weeklyEnd),
        primary: true,
        });
    }

    return rows;
  },
};
