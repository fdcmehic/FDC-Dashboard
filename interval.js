import { existsSync } from 'fs';
import {
  CONFIG_FILE,
  MIN_REFRESH_MS,
  formatMs,
  parseDurationToMs,
  readRefreshIntervalMs,
  writeRefreshIntervalMs,
} from './lib/config.js';

export async function runInterval(arg) {
  if (!arg) {
    const current = readRefreshIntervalMs();
    const isDefault = !existsSync(CONFIG_FILE);
    console.log(`\n  Refresh interval: ${formatMs(current)}${isDefault ? ' (default)' : ''}\n`);
    return;
  }

  let ms;
  try {
    ms = parseDurationToMs(arg);
  } catch (err) {
    console.error(`\n  ${err.message}\n`);
    process.exit(1);
  }

  if (ms < MIN_REFRESH_MS) {
    console.error(`\n  Minimum interval is ${formatMs(MIN_REFRESH_MS)}\n`);
    process.exit(1);
  }

  writeRefreshIntervalMs(ms);
  console.log(`\n  Refresh interval set to ${formatMs(ms)} → applies next launch\n`);
}
