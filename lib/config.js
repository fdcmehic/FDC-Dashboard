import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';

import { FDCDASH_DIR } from './browser.js';

export const CONFIG_FILE = path.join(FDCDASH_DIR, 'config.json');

export const DEFAULT_REFRESH_MS = 10 * 60 * 1000; // 10 minutes
export const MIN_REFRESH_MS = 60 * 1000;          // 1 minute floor (live scrapes are heavy)

const DURATION_MULTIPLIERS = { s: 1000, m: 60000, h: 3600000 };

/** Parse "5m" / "30s" / "1h" / bare number (minutes) into milliseconds. Throws on invalid input. */
export function parseDurationToMs(str) {
  const raw = String(str ?? '').trim();
  const m = raw.match(/^(\d+(?:\.\d+)?)\s*(s|m|h)?$/i);
  if (!m) {
    throw new Error(`Invalid duration: "${str}". Use forms like 5m, 30s, 1h, or a number of minutes.`);
  }
  const value = parseFloat(m[1]);
  const unit = (m[2] || 'm').toLowerCase();
  return Math.round(value * DURATION_MULTIPLIERS[unit]);
}

export function readConfig() {
  if (!existsSync(CONFIG_FILE)) return {};
  try {
    const raw = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writeConfig(config) {
  mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2) + '\n');
}

export function readRefreshIntervalMs() {
  const ms = readConfig().refreshIntervalMs;
  return Number.isFinite(ms) && ms >= MIN_REFRESH_MS ? ms : DEFAULT_REFRESH_MS;
}

export function writeRefreshIntervalMs(ms) {
  writeConfig({ ...readConfig(), refreshIntervalMs: ms });
}

/** Human label for a millisecond duration, e.g. 300000 → "5m", 5400000 → "1h 30m". */
export function formatMs(ms) {
  const totalMins = Math.round(ms / 60000);
  if (totalMins < 60) return `${totalMins}m`;
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
