#!/usr/bin/env node
/**
 * dashboard.js
 * Terminal dashboard for AI subscription usage.
 * Scrapes active plugins and renders live in terminal.
 *
 * Usage:
 *   fdcdash                      — Pace Preview (interactive: r / q)
 *   fdcdash supported|list|add|remove|login — subcommands
 *   fdcdash --watch              — auto-refresh every 10 min
 *   fdcdash --smoke-once         — one render then exit (CI / smoke)
 *
 * The data layer + pace math live in lib/engine.js (shared with the tray
 * gadget). This file is the terminal renderer + interactive/watch loops only.
 */

import readline from 'readline';
import {
  A,
  bar,
  hr,
  normalizeData,
  readCache,
  emptyDashboardData,
  buildPacePreviewRows,
  loadActivePlugins,
  scrapeAllData,
} from './lib/engine.js';

const WATCH = process.argv.includes('--watch');
const CACHED_ONLY = process.argv.includes('--cached');
const SMOKE_ONCE = process.argv.includes('--smoke-once');
const WATCH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const PACE_BAR_SCALE = 0.7;

function spinnerFrames() {
  return ['⠋','⠙','⠹','⠸','⠼','⠴','⠦','⠧','⠇','⠏'];
}

function fmtCountdown(ms) {
  if (ms <= 0) return 'refreshing...';
  const m = Math.floor(ms / 60000);
  return m < 1 ? '<1m' : `${m}m`;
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
    const deltaLabel = (delta > 0 ? `+${Math.round(delta)}%` : `${Math.round(delta)}%`).padStart(4);
    const resetText = row.resetText ? `  ${A.dim}${A.gray}${row.resetText}${A.reset}` : '';
    const staleText = row.staleError
      ? `  ${A.yellow}! stale${A.reset}`
      : '';
    const barWidth = Math.max(1, Math.round((row.barWidth || 24) * PACE_BAR_SCALE));
    push(
      `  ${A.gray}${row.label.padEnd(12)}${A.reset}  `,
      bar(row.usedPct, color, barWidth),
      `  ${color}${A.bold}${String(row.usedPct).padStart(3)}%${A.reset}`,
      `  ${A.dim}${A.gray}cycle ${String(row.elapsedPct).padStart(3)}% - ${A.reset}${color}${deltaLabel}${A.reset}${resetText}${staleText}`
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
  push(`  ${A.bold}${A.white}Usage Dashboard${A.reset}   ${A.dim}${A.gray}updated: ${updatedAt || 'pending'}${A.reset}`);
  if (service) {
    push(`  ${A.dim}${A.gray}service filter: ${service}${A.reset}`);
  }
  push('');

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

/** Spinner wrapper around the shared headless scrape (engine.scrapeAllData). */
async function scrapeAll(visiblePlugins, service) {
  const cached = readCache();
  const frames = spinnerFrames();
  const targetLabel = service ? ` ${service}` : '';
  const cachedLabel = cached?.updatedAt ? `  ${A.dim}${A.gray}cached: ${cached.updatedAt}${A.reset}` : '';
  let fi = 0;

  const spinner = setInterval(() => {
    process.stdout.write(`\r  ${A.gray}${frames[fi++ % frames.length]} Scraping${targetLabel}...${A.reset}${cachedLabel}  `);
  }, 80);

  try {
    return await scrapeAllData(visiblePlugins, service);
  } finally {
    clearInterval(spinner);
    process.stdout.write('\r' + ' '.repeat(30) + '\r');
  }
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
