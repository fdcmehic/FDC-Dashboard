#!/usr/bin/env node
/**
 * Phase 2 task 2.8 — automated slice of the lifecycle smoke test.
 * Backs up and restores `subscriptions.json` and `sessions/claude-pro.json`.
 *
 * Covers: empty → onboarding hint; subscriptions = claude-pro only → one-shot dashboard;
 * `fdcdash remove claude-pro` → empty list.
 *
 * Does not open a browser (`fdcdash add` / `fdcdash login` remain manual).
 */

import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NODE = process.execPath;
const SUB = join(ROOT, 'subscriptions.json');
const SESSION = join(ROOT, 'sessions', 'claude-pro.json');
const COMPACT = join(ROOT, 'dashboard-compact.js');

let hadSub = false;
let prevSub = '';
let hadSession = false;
let prevSession = null;

function backup() {
  hadSub = existsSync(SUB);
  prevSub = hadSub ? readFileSync(SUB, 'utf8') : '';
  hadSession = existsSync(SESSION);
  prevSession = hadSession ? readFileSync(SESSION) : null;
}

function restore() {
  if (hadSub) writeFileSync(SUB, prevSub, 'utf8');
  else if (existsSync(SUB)) unlinkSync(SUB);

  if (hadSession && prevSession) {
    mkdirSync(dirname(SESSION), { recursive: true });
    writeFileSync(SESSION, prevSession);
  } else if (!hadSession && existsSync(SESSION)) {
    try {
      unlinkSync(SESSION);
    } catch {
      // ignore
    }
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

backup();

try {
  // 1) Empty subscriptions → onboarding hint
  writeFileSync(SUB, '[]\n', 'utf8');
  const outEmpty = execFileSync(NODE, [COMPACT], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  assert(
    /fdcdash add/i.test(outEmpty),
    'Expected onboarding hint to mention fdcdash add',
  );

  // 2) Claude only → smoke-once (live scrape)
  writeFileSync(SUB, '[{"id":"claude-pro"}]\n', 'utf8');
  // Live scrape (not --cached) so session/error messages match current code paths.
  const dashArgs = [join(ROOT, 'dashboard.js'), '--no-models', '--smoke-once'];
  execFileSync(NODE, dashArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  });

  // 3) Remove claude-pro
  execFileSync(NODE, [COMPACT, 'remove', 'claude-pro'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  });

  const raw = readFileSync(SUB, 'utf8');
  const parsed = JSON.parse(raw);
  assert(Array.isArray(parsed) && parsed.length === 0, 'Expected empty subscriptions after remove');

  // 4) Empty again → hint
  const outAgain = execFileSync(NODE, [COMPACT], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  assert(/fdcdash add/i.test(outAgain), 'Expected onboarding hint after remove');

  console.log('\n  smoke-lifecycle: OK\n');
} finally {
  restore();
}
