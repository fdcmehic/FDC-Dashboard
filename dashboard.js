#!/usr/bin/env node
/**
 * dashboard.js
 * Terminal dashboard for AI subscription usage.
 * Scrapes active plugins and renders live in terminal.
 *
 * Usage:
 *   node dashboard.js            — scrape once and show (interactive: r / q)
 *   node dashboard.js --watch    — auto-refresh every 10 min
 *   node dashboard.js --smoke-once — one render + short countdown tick test, then exit (no TTY hang)
 */

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { fileURLToPath, pathToFileURL } from 'url';
import { SUBSCRIPTIONS_FILE } from './lib/subscriptions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * True when this file is the process entry (e.g. `fdcdashfull` / `node dashboard.js`).
 * String compare on `path.resolve` alone fails on Windows (casing, symlinks, npm `.cmd` shims).
 */
function isDashboardPrimaryEntry() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const fromArgv = realpathSync(path.resolve(entry));
    const fromThis = realpathSync(fileURLToPath(import.meta.url));
    if (process.platform === 'win32') {
      return fromArgv.toLowerCase() === fromThis.toLowerCase();
    }
    return fromArgv === fromThis;
  } catch {
    return false;
  }
}
const CACHE_FILE = path.join(os.homedir(), '.fdcdash', 'cache.json');

const WATCH = process.argv.includes('--watch');
const CACHED_ONLY = process.argv.includes('--cached');
const NO_MODELS = process.argv.includes('--no-models');
const SMOKE_ONCE = process.argv.includes('--smoke-once');
const WATCH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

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

function spinnerFrames() {
  return ['⠋','⠙','⠹','⠸','⠼','⠴','⠦','⠧','⠇','⠏'];
}

function fmtCountdown(ms) {
  if (ms <= 0) return 'refreshing...';
  const m = Math.floor(ms / 60000);
  return m < 1 ? '<1m' : `${m}m`;
}

function parseDashboardDate(dateStr, defaultYear = new Date().getFullYear(), rollForwardIfPast = !/\d{4}/.test(dateStr || '')) {
  if (!dateStr || dateStr === '—') return null;
  const hasYear = /\d{4}/.test(dateStr);
  const str = hasYear ? dateStr : `${dateStr}, ${defaultYear}`;
  const d = new Date(str);
  if (isNaN(d)) return null;
  d.setHours(0, 0, 0, 0);

  if (!hasYear && rollForwardIfPast) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (d < today) d.setFullYear(d.getFullYear() + 1);
  }

  return d;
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

function cycleElapsedPct(startDate, endDate) {
  if (!startDate || !endDate || endDate <= startDate) return null;
  const now = new Date();
  const total = endDate - startDate;
  const elapsed = Math.max(0, Math.min(total, now - startDate));
  return Math.round(elapsed / total * 100);
}

function paceColor(delta) {
  if (delta > 15) return A.red;
  if (delta > 5) return A.orange;
  return A.green;
}

function paceLabel(delta) {
  if (delta > 5) return `ahead ${Math.round(delta)}%`;
  if (delta < -5) return `behind ${Math.round(Math.abs(delta))}%`;
  return 'on track';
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
  parseDashboardDate,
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
    const pluginPath = path.join(__dirname, 'plugins', `${id}.js`);
    try {
      const mod = await import(pathToFileURL(pluginPath).href);
      plugins.push(mod.default);
    } catch (error) {
      console.error(`Failed to load plugin '${id}': ${error.message}`);
    }
  }

  return { plugins, configMissing: false };
}

async function getVisiblePlugins() {
  const { plugins, configMissing } = await loadActivePlugins();
  if (plugins.length === 0) return { plugins: [], configMissing };

  const service = parseServiceArg(process.argv, plugins);
  return {
    plugins: service ? plugins.filter(plugin => plugin.id === service) : plugins,
    configMissing,
    service,
  };
}

/** Plugin ids only (no v1 short-name aliases). */
function parseServiceArg(argv, plugins) {
  const idx = argv.indexOf('--service');
  if (idx === -1) return null;

  const service = argv[idx + 1]?.toLowerCase();
  const ids = plugins.map(plugin => plugin.id);
  if (!ids.includes(service)) {
    throw new Error(`Invalid --service value. Use one of: ${ids.join(', ')}`);
  }

  return service;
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
    const pluginRows = plugin.paceRows?.(data[plugin.id], { helpers }) || [];
    if (pluginRows.length === 0) continue;
    if (rows.length > 0 && !rows[rows.length - 1]?.spacer) rows.push({ spacer: true });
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

function renderPaceRows(push, rows) {
  for (const row of rows) {
    if (row.summarySpacer) {
      push('');
      continue;
    }
    if (row.spacer) {
      push('');
      continue;
    }
    const delta = row.usedPct - row.elapsedPct;
    const color = paceColor(delta);
    const label = paceLabel(delta);
    push(
      `  ${A.gray}${row.label.padEnd(12)}${A.reset}  `,
      bar(row.usedPct, color, row.barWidth || 24),
      `  ${color}${A.bold}${String(row.usedPct).padStart(3)}%${A.reset}`,
      `  ${A.dim}${A.gray}cycle ${String(row.elapsedPct).padStart(3)}% · ${A.reset}${color}${label}${A.reset}`
    );
  }
}

let nextRefreshAt = 0;
let countdownTimer = null;

function startCountdown() {
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    const remaining = nextRefreshAt - Date.now();
    const line = `  ${A.dim}${A.gray}Next refresh in ${fmtCountdown(remaining)} · r) refresh now · q) quit${A.reset}`;
    process.stdout.write(`\x1b[2A\x1b[2K\r${line}\x1b[2B\r`);
  }, 1000);
}

function stopCountdown() {
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
}

function clearTerminal() {
  console.clear();
  process.stdout.write('\x1b[H\x1b[2J\x1b[3J');
  readline.cursorTo(process.stdout, 0, 0);
}

function renderDashboard(data, updatedAt, visiblePlugins, service) {
  const normalized = normalizeData(data);
  const lines = [];
  const push = (...args) => lines.push(args.join(''));

  push('');
  const dashTitle = NO_MODELS ? 'Usage Dashboard Compact' : 'Usage Dashboard Full';
  push(`  ${A.bold}${A.white}${dashTitle}${A.reset}   ${A.dim}${A.gray}updated: ${updatedAt || 'pending'}${A.reset}`);
  if (service) {
    push(`  ${A.dim}${A.gray}service filter: ${service}${A.reset}`);
  }
  push('');

  for (const plugin of visiblePlugins) {
    const pluginLines = plugin.render(normalized[plugin.id], {
      noModels: NO_MODELS,
      helpers,
    });
    lines.push(...pluginLines);
  }

  const paceRows = buildPacePreviewRows(normalized, visiblePlugins);
  if (paceRows.length > 0) {
    push(`  ${A.bold}${A.white}Pace Preview${A.reset}  ${A.dim}${A.gray}usage vs cycle elapsed${A.reset}`);
    push(hr());
    renderPaceRows(push, paceRows);
    push('');
  }

  push(hr());
  const remaining = nextRefreshAt > Date.now() ? nextRefreshAt - Date.now() : WATCH_INTERVAL_MS;
  push(`  ${A.dim}${A.gray}Next refresh in ${fmtCountdown(remaining)} · r) refresh now · q) quit${A.reset}`);
  push('');

  clearTerminal();
  process.stdout.write(lines.join('\n') + '\n');
}

async function scrapeAll(visiblePlugins, service) {
  const cached = readCache();
  const data = normalizeData(cached || emptyDashboardData());
  const frames = spinnerFrames();
  const targetIds = visiblePlugins.map(plugin => plugin.id);
  const targetLabel = service ? ` ${service}` : '';
  const cachedLabel = cached?.updatedAt ? `  ${A.dim}${A.gray}cached: ${cached.updatedAt}${A.reset}` : '';
  let fi = 0;

  const spinner = setInterval(() => {
    process.stdout.write(`\r  ${A.gray}${frames[fi++ % frames.length]} Scraping${targetLabel}...${A.reset}${cachedLabel}  `);
  }, 80);

  const now = new Date().toLocaleString('en-GB', {
    day: '2-digit', month: 'short',
    hour: '2-digit', minute: '2-digit'
  });

  const results = await Promise.allSettled(
    visiblePlugins.map(plugin => plugin.scrape())
  );

  clearInterval(spinner);
  process.stdout.write('\r' + ' '.repeat(30) + '\r');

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

function renderOnboardingHint() {
  clearTerminal();
  process.stdout.write(`\n  ${A.bold}${A.white}FDCDash${A.reset}\n\n  ${A.dim}${A.gray}run fdcdash add to get started${A.reset}\n\n`);
}

async function interactive(visiblePlugins, service) {
  readline.emitKeypressEvents(process.stdin);
  if (process.stdin.isTTY) process.stdin.setRawMode(true);

  let data = CACHED_ONLY
    ? (readCache() || emptyDashboardData())
    : await scrapeAll(visiblePlugins, service);
  nextRefreshAt = Date.now() + WATCH_INTERVAL_MS;
  renderDashboard(data, data.updatedAt, visiblePlugins, service);
  startCountdown();

  setInterval(async () => {
    stopCountdown();
    clearTerminal();
    data = await scrapeAll(visiblePlugins, service);
    nextRefreshAt = Date.now() + WATCH_INTERVAL_MS;
    renderDashboard(data, data.updatedAt, visiblePlugins, service);
    startCountdown();
  }, WATCH_INTERVAL_MS);

  process.stdin.on('keypress', async (ch, key) => {
    if (!key) return;
    if (key.name === 'q' || (key.ctrl && key.name === 'c')) {
      stopCountdown();
      process.stdout.write('\n');
      process.exit(0);
    }
    if (key.name === 'r') {
      stopCountdown();
      clearTerminal();
      data = await scrapeAll(visiblePlugins, service);
      nextRefreshAt = Date.now() + WATCH_INTERVAL_MS;
      renderDashboard(data, data.updatedAt, visiblePlugins, service);
      startCountdown();
    }
  });
}

async function watchMode(visiblePlugins, service) {
  const run = async () => {
    stopCountdown();
    clearTerminal();
    const data = await scrapeAll(visiblePlugins, service);
    nextRefreshAt = Date.now() + WATCH_INTERVAL_MS;
    renderDashboard(data, data.updatedAt, visiblePlugins, service);
    startCountdown();
  };
  await run();
  setInterval(run, WATCH_INTERVAL_MS);
}

/** One scrape/render, run countdown timer briefly (exercises `\x1b[2A` refresh line), then exit — no keypress loop. */
async function smokeOnce(visiblePlugins, service) {
  let data = CACHED_ONLY
    ? (readCache() || emptyDashboardData())
    : await scrapeAll(visiblePlugins, service);
  nextRefreshAt = Date.now() + WATCH_INTERVAL_MS;
  renderDashboard(data, data.updatedAt, visiblePlugins, service);
  startCountdown();
  await new Promise(r => setTimeout(r, 2600));
  stopCountdown();
  process.exit(0);
}

export async function runDashboard() {
  const { plugins: visiblePlugins, service } = await getVisiblePlugins();

  if (visiblePlugins.length === 0) {
    renderOnboardingHint();
    process.exit(0);
  }

  if (SMOKE_ONCE) {
    await smokeOnce(visiblePlugins, service);
    return;
  }

  if (WATCH) {
    await watchMode(visiblePlugins, service);
  } else {
    await interactive(visiblePlugins, service);
  }
}

if (isDashboardPrimaryEntry()) {
  await runDashboard();
}
