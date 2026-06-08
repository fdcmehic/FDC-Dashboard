/**
 * lib/engine.js
 * Shared data layer + pace math for FDCDash.
 *
 * Owns everything independent of the terminal renderer: the ANSI palette and
 * bar/number helpers, all date/pace math, the `helpers` object passed to
 * plugins, subscription/plugin loading, the cache read/write, and the headless
 * scrape orchestration (`scrapeAllData`).
 *
 * Consumed by:
 *   - dashboard.js  (terminal CLI renderer)
 *   - gadget/       (Electron tray gadget, via dynamic import)
 *
 * Extracted from dashboard.js verbatim — behaviour is unchanged.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { SUBSCRIPTIONS_FILE } from './subscriptions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const CACHE_FILE = path.join(os.homedir(), '.fdcdash', 'cache.json');

// ─── ANSI helpers ─────────────────────────────────────────────────────────────
const A = {
  reset:  '\x1b[0m',
  bold:   '\x1b[1m',
  dim:    '\x1b[2m',
  purple: '\x1b[38;5;135m',
  blue:   '\x1b[38;5;75m',
  teal:   '\x1b[38;5;79m',
  white:  '\x1b[97m',
  gray:   '\x1b[38;5;245m',
  yellow: '\x1b[38;5;220m',
  green:  '\x1b[38;5;114m',
  red:    '\x1b[38;5;203m',
  orange: '\x1b[38;5;215m',
};

const NEUTRAL_BAR_COLOR = A.gray;

const W = process.stdout.columns || 72;

function bar(pct, color, width = 30) {
  pct = Math.max(0, Math.min(100, pct));
  const filled = Math.round(pct * width / 100);
  const empty = width - filled;
  return color + '█'.repeat(filled) + A.dim + A.gray + '░'.repeat(empty) + A.reset;
}

function pctColor(p) {
  if (p > 80) return A.red;
  if (p > 60) return A.orange;
  return A.green;
}

function hr(char = '─') {
  return A.dim + A.gray + char.repeat(Math.min(W, 66)) + A.reset;
}

function fmtMins(mins) {
  mins = parseInt(mins) || 0;
  if (!mins) return '—';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function parseDashboardDate(dateStr, defaultYear = new Date().getFullYear(), rollForwardIfPast = !/\d{4}/.test(dateStr || '')) {
  if (!dateStr || dateStr === '—') return null;
  const hasYear = /\d{4}/.test(dateStr);
  const normalized = String(dateStr)
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  const str = hasYear ? normalized : `${normalized}, ${defaultYear}`;
  const d = new Date(str);
  if (isNaN(d)) return null;
  const hasTime = /\d{1,2}:\d{2}\s*(?:AM|PM)?/i.test(normalized);
  if (!hasTime) d.setHours(0, 0, 0, 0);

  if (!hasYear && rollForwardIfPast) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (d < today) d.setFullYear(d.getFullYear() + 1);
  }

  return d;
}

/** Tries parseDashboardDate plus common billing reset formats (e.g. "20 May 2026"). */
function parseResetDateLoose(dateStr, defaultYear = new Date().getFullYear()) {
  const direct = parseDashboardDate(dateStr, defaultYear);
  if (direct) return direct;

  if (!dateStr || dateStr === '—') return null;

  const normalized = String(dateStr)
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, '$1')
    .replace(/\s+at\s+/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const iso = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const d = new Date(+iso[1], +iso[2] - 1, +iso[3]);
    if (!isNaN(d.getTime())) return d;
  }

  const hasYear = /\d{4}/.test(normalized);
  const roll = !hasYear;

  const dmy = normalized.match(/^(\d{1,2})\s+([A-Za-z]{3,9})(?:\s+(\d{4}))?$/i);
  if (dmy) {
    const str = hasYear ? `${dmy[2]} ${dmy[1]}, ${dmy[3]}` : `${dmy[2]} ${dmy[1]}, ${defaultYear}`;
    const d = parseDashboardDate(str, defaultYear, roll);
    if (d) return d;
  }

  const mdy = normalized.match(/^([A-Za-z]{3,9})\s+(\d{1,2})(?:,?\s+(\d{4}))?$/i);
  if (mdy) {
    const str = hasYear ? `${mdy[1]} ${mdy[2]}, ${mdy[3]}` : `${mdy[1]} ${mdy[2]}, ${defaultYear}`;
    const d = parseDashboardDate(str, defaultYear, roll);
    if (d) return d;
  }

  return null;
}

function parseWeekdayReset(dateStr) {
  if (!dateStr) return null;
  const m = dateStr.match(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!m) return null;

  const weekdayMap = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const targetDay = weekdayMap[m[1].slice(0, 3).toLowerCase()];
  let hour = parseInt(m[2], 10);
  const minute = parseInt(m[3] || '0', 10);
  const meridiem = (m[4] || '').toUpperCase();

  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;

  const now = new Date();
  const d = new Date(now);
  d.setSeconds(0, 0);
  d.setHours(hour, minute, 0, 0);
  const diff = (targetDay - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + diff);
  if (d <= now) d.setDate(d.getDate() + 7);
  return d;
}

function daysUntilStr(dateStr) {
  if (!dateStr || dateStr === '—') return '';
  try {
    const d = parseDashboardDate(dateStr);
    if (!d) return '';
    const days = Math.ceil((d - Date.now()) / 86400000);
    if (days <= 0) return '';
    return ` — in ${days} day${days === 1 ? '' : 's'}`;
  } catch {
    return '';
  }
}

function addMonthsClamped(date, months) {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, maxDay));
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatCountdownFromDate(targetDate, mode = 'days') {
  if (!targetDate || Number.isNaN(targetDate.getTime())) return '';

  const diffMins = Math.ceil((targetDate.getTime() - Date.now()) / 60000);
  if (diffMins <= 0) return 'resets now';

  const pluralize = (value, unit) => `${value} ${unit}${value === 1 ? '' : 's'}`;

  if (mode === 'hours') {
    if (diffMins >= 60) return `resets in ${pluralize(Math.ceil(diffMins / 60), 'hour')}`;
    return `resets in ${pluralize(diffMins, 'minute')}`;
  }

  if (mode === 'detailed') {
    const hours = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    if (hours <= 0) return `resets in ${pluralize(diffMins, 'minute')}`;
    if (mins <= 0) return `resets in ${pluralize(hours, 'hour')}`;
    return `resets in ${pluralize(hours, 'hour')} ${pluralize(mins, 'minute')}`;
  }

  if (mode === 'compact') {
    const days = Math.floor(diffMins / (24 * 60));
    const hours = Math.floor((diffMins % (24 * 60)) / 60);
    const mins = diffMins % 60;

    if (days > 0) {
      if (hours > 0) return `resets in ${days}d ${hours}h`;
      return `resets in ${days}d`;
    }
    if (hours > 0) {
      if (mins > 0) return `resets in ${hours}h ${mins}m`;
      return `resets in ${hours}h`;
    }
    return `resets in ${mins}m`;
  }

  if (diffMins >= 24 * 60) return `resets in ${pluralize(Math.ceil(diffMins / (24 * 60)), 'day')}`;
  if (diffMins >= 60) return `resets in ${pluralize(Math.ceil(diffMins / 60), 'hour')}`;
  return `resets in ${pluralize(diffMins, 'minute')}`;
}

function formatResetValue(targetDate, mode = 'compact') {
  const text = formatCountdownFromDate(targetDate, mode);
  if (!text) return '';
  if (text === 'resets now') return 'now';
  return text.replace(/^resets in\s+/, '');
}

function cycleElapsedPct(startDate, endDate) {
  if (!startDate || !endDate || endDate <= startDate) return null;
  const now = new Date();
  const total = endDate - startDate;
  const elapsed = Math.max(0, Math.min(total, now - startDate));
  return Math.round(elapsed / total * 100);
}

function parseBillingStart(billingPeriod, resetDateStr) {
  if (!billingPeriod || billingPeriod === '—') return null;
  const parts = billingPeriod.split(/\s+-\s+/);
  if (parts.length !== 2) return null;

  const resetDate = parseDashboardDate(resetDateStr);
  const defaultYear = resetDate?.getFullYear() || new Date().getFullYear();
  return parseDashboardDate(parts[0], defaultYear, false);
}

const helpers = {
  A,
  NEUTRAL_BAR_COLOR,
  bar,
  pctColor,
  hr,
  fmtMins,
  daysUntilStr,
  formatCountdownFromDate,
  formatResetValue,
  parseDashboardDate,
  parseResetDateLoose,
  parseWeekdayReset,
  addMonthsClamped,
  cycleElapsedPct,
  parseBillingStart,
};

async function loadActivePlugins() {
  if (!existsSync(SUBSCRIPTIONS_FILE)) return { plugins: [], configMissing: true };

  let raw;
  try {
    raw = JSON.parse(readFileSync(SUBSCRIPTIONS_FILE, 'utf8'));
  } catch {
    throw new Error('Invalid subscriptions.json');
  }

  if (!Array.isArray(raw) || raw.length === 0) return { plugins: [], configMissing: false };

  const ids = raw.map(entry => typeof entry === 'string' ? entry : entry?.id).filter(Boolean);
  const plugins = [];

  for (const id of ids) {
    const pluginPath = path.join(ROOT, 'plugins', `${id}.js`);
    try {
      const mod = await import(pathToFileURL(pluginPath).href);
      plugins.push(mod.default);
    } catch (error) {
      console.error(`Failed to load plugin '${id}': ${error.message}`);
    }
  }

  return { plugins, configMissing: false };
}

function emptyDashboardData() {
  return { updatedAt: null };
}

const V1_CACHE_KEY_MAP = {
  claude: 'claude-pro',
  cursor: 'cursor-pro',
  copilot: 'copilot-pro',
};

function normalizeData(data = {}) {
  if (!data || typeof data !== 'object') return emptyDashboardData();

  const normalized = { updatedAt: data.updatedAt || null };
  for (const [key, value] of Object.entries(data)) {
    if (key === 'updatedAt') continue;
    const normalizedKey = V1_CACHE_KEY_MAP[key] || key;
    normalized[normalizedKey] = value || {};
  }
  return normalized;
}

function readCache() {
  if (!existsSync(CACHE_FILE)) return null;

  try {
    return normalizeData(JSON.parse(readFileSync(CACHE_FILE, 'utf8')));
  } catch {
    return null;
  }
}

function writeCache(data) {
  try {
    mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    writeFileSync(CACHE_FILE, JSON.stringify(normalizeData(data), null, 2));
  } catch {
    // Cache writes are best-effort only.
  }
}

function buildPacePreviewRows(data, visiblePlugins) {
  const rows = [];
  const primaryRows = [];

  for (const plugin of visiblePlugins) {
    const raw = data[plugin.id] || {};
    const scrapeError = raw.error;
    const paceInput = scrapeError ? { ...raw, error: undefined } : raw;
    const pluginRows = plugin.paceRows?.(paceInput, { helpers }) || [];
    if (pluginRows.length === 0) continue;
    if (rows.length > 0 && !rows[rows.length - 1]?.spacer) rows.push({ spacer: true });
    if (scrapeError) {
      for (const row of pluginRows) row.staleError = scrapeError;
    }
    rows.push(...pluginRows);
    primaryRows.push(...pluginRows.filter(row => row.primary));
  }

  if (primaryRows.length > 0) {
    rows.push({ summarySpacer: true });
    rows.push({
      label: 'Overall',
      usedPct: Math.round(primaryRows.reduce((sum, row) => sum + row.usedPct, 0) / primaryRows.length),
      elapsedPct: Math.round(primaryRows.reduce((sum, row) => sum + row.elapsedPct, 0) / primaryRows.length),
      barWidth: 24,
    });
  }

  return rows;
}

/**
 * Headless scrape orchestration shared by the CLI and the gadget.
 * Scrapes every plugin in `visiblePlugins`, merges results into the cache,
 * stamps `updatedAt`, persists, and returns the new data. No terminal output.
 */
async function scrapeAllData(visiblePlugins, service = null) {
  const cached = readCache();
  const data = normalizeData(cached || emptyDashboardData());
  const targetIds = visiblePlugins.map(plugin => plugin.id);

  const now = new Date().toLocaleString('en-GB', {
    day: '2-digit', month: 'short',
    hour: '2-digit', minute: '2-digit'
  });

  const results = await Promise.allSettled(
    visiblePlugins.map(plugin => plugin.scrape())
  );

  for (const [index, plugin] of visiblePlugins.entries()) {
    const result = results[index];
    data[plugin.id] = result.status === 'fulfilled'
      ? result.value
      : { ...(data[plugin.id] || {}), error: result.reason?.message || 'Failed' };
  }

  if (service) {
    for (const key of Object.keys(data)) {
      if (key !== 'updatedAt' && !targetIds.includes(key)) delete data[key];
    }
  }

  data.updatedAt = now;
  writeCache(data);
  return data;
}

export {
  CACHE_FILE,
  A,
  NEUTRAL_BAR_COLOR,
  bar,
  pctColor,
  hr,
  fmtMins,
  helpers,
  loadActivePlugins,
  emptyDashboardData,
  normalizeData,
  readCache,
  writeCache,
  buildPacePreviewRows,
  scrapeAllData,
};
