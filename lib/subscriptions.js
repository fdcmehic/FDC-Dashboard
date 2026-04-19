import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

import { FDCDASH_DIR } from './browser.js';

export const SUBSCRIPTIONS_FILE = path.join(FDCDASH_DIR, 'subscriptions.json');

export function parseSubscriptionEntries(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(entry => (typeof entry === 'string' ? { id: entry } : entry))
    .filter(entry => entry && typeof entry.id === 'string' && entry.id.length > 0);
}

export function readSubscriptionEntries() {
  if (!existsSync(SUBSCRIPTIONS_FILE)) return [];
  let raw;
  try {
    raw = JSON.parse(readFileSync(SUBSCRIPTIONS_FILE, 'utf8'));
  } catch {
    throw new Error('Invalid subscriptions.json');
  }
  return parseSubscriptionEntries(raw);
}

export function readSubscriptionIds() {
  return readSubscriptionEntries().map(e => e.id);
}

export function writeSubscriptionIds(ids) {
  mkdirSync(path.dirname(SUBSCRIPTIONS_FILE), { recursive: true });
  const unique = [...new Set(ids)];
  const data = unique.map(id => ({ id }));
  writeFileSync(SUBSCRIPTIONS_FILE, JSON.stringify(data, null, 2) + '\n');
}
