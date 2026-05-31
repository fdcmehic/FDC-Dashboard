import path from 'path';
import readline from 'readline';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'fs';
import net from 'net';
import os from 'os';
import { execFileSync, spawn } from 'child_process';
import { pathToFileURL } from 'url';
import { chromium } from 'playwright';
import { getBrowserLaunchOptions, resolveBrowserExecutablePath, SESSIONS_DIR } from './browser.js';
import { readSubscriptionIds } from './subscriptions.js';

let sharedRl;
function getAsk() {
  if (!sharedRl) {
    sharedRl = readline.createInterface({ input: process.stdin, output: process.stdout });
  }
  return q => new Promise(r => sharedRl.question(q, r));
}

const LOGIN_STATE_DIR = path.join(path.dirname(SESSIONS_DIR), '.fdcdash-login');

function ensureLoginStateDir() {
  mkdirSync(LOGIN_STATE_DIR, { recursive: true });
}

function stateFileFor(plugin) {
  ensureLoginStateDir();
  return path.join(LOGIN_STATE_DIR, `${plugin.id}.json`);
}

function writeExternalLoginState(plugin, state) {
  writeFileSync(stateFileFor(plugin), JSON.stringify(state, null, 2));
}

function readExternalLoginState(plugin) {
  const file = stateFileFor(plugin);
  if (!existsSync(file)) {
    throw new Error(`No pending login state for ${plugin.id}. Run: fdcdash login ${plugin.id}`);
  }
  const state = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof state === 'string' || !state?.port) {
    throw new Error(`Pending login state for ${plugin.id} is from an older flow. Run: fdcdash login ${plugin.id}`);
  }
  return state;
}

function clearExternalLoginState(plugin) {
  const file = stateFileFor(plugin);
  if (existsSync(file)) unlinkSync(file);
}

export function closeLoginReadline() {
  if (sharedRl) {
    sharedRl.close();
    sharedRl = null;
  }
}

function authLooksBlocked(url, title = '') {
  return /accounts\.google\.com|github\.com\/login|authenticator\.cursor\.sh|\/login\b|\/signin\b/i.test(url)
    || /just a moment|security verification/i.test(title);
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function getActivePage(ctx, fallbackPage) {
  const pages = ctx.pages().filter(p => !p.isClosed());
  return pages.at(-1) || fallbackPage;
}

function openManualChrome(profileDir, url, port) {
  const executablePath = resolveBrowserExecutablePath();
  if (!executablePath) {
    throw new Error('Google Chrome not found. Install Chrome or set CHROME_PATH.');
  }

  const child = spawn(executablePath, [
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`,
    '--no-first-run',
    '--no-default-browser-check',
    url,
  ], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return child;
}

/** Stop the manual Chrome we spawned so Windows can delete the temp profile (avoids EPERM on rm). */
async function stopManualChromeByPid(pid) {
  if (pid == null || Number.isNaN(pid)) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(pid, 'SIGTERM');
      } catch (e) {
        if (e.code !== 'ESRCH') throw e;
      }
    }
  } catch {
    // Process may already have exited.
  }
  await sleep(800);
}

async function removeProfileDirSafe(dir) {
  const delays = [200, 450, 800, 1400, 2200];
  for (let i = 0; i <= delays.length; i++) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return;
    } catch (e) {
      if (e.code !== 'EPERM' && e.code !== 'EBUSY') throw e;
      if (i === delays.length) break;
      await sleep(delays[i]);
    }
  }
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EBUSY') {
      console.error(
        `  Note: could not delete the temp Chrome profile folder (still locked). You can remove it later:\n    ${dir}\n`,
      );
      return;
    }
    throw e;
  }
}

function allocatePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : null;
      server.close(() => {
        if (port) resolve(port);
        else reject(new Error('Could not allocate a local debug port'));
      });
    });
    server.on('error', reject);
  });
}

async function importExternalChromeProfile(plugin, sessionFile, loginState) {
  let browser;
  try {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${loginState.port}`)
      .catch(() => {
        throw new Error(`Could not attach to the manual Chrome window. Keep it open and retry: fdcdash login ${plugin.id} --complete`);
      });

    const ctx = browser.contexts()[0];
    if (!ctx) {
      throw new Error(`Could not access the manual Chrome profile. Keep the login window open and retry: fdcdash login ${plugin.id} --complete`);
    }

    const page = getActivePage(ctx, ctx.pages()[0] || await ctx.newPage());
    if (plugin.verifySession && !plugin.skipVerifyOnManualLogin) {
      const ok = await plugin.verifySession(page).catch(() => false);
      if (!ok) {
        throw new Error(`Could not verify ${plugin.name} login from the open Chrome window`);
      }
    }

    await ctx.storageState({ path: sessionFile });
    console.log(`  Session saved → sessions/${plugin.sessionFile}\n`);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

export async function performExternalChromeLogin(plugin) {
  const profileDir = mkdtempSync(path.join(os.tmpdir(), 'fdcdash-login-'));
  const port = await allocatePort();

  console.log(`\n  ${plugin.name} — ${plugin.loginUrl}`);
  console.log('  ─────────────────────────────────────────\n');
  console.log(`  ${plugin.loginHint || `Log in to ${plugin.name} in Chrome, then press Enter here`}`);
  console.log('  Opening a normal Chrome window for manual sign-in...\n');

  const child = openManualChrome(profileDir, plugin.loginUrl, port);
  writeExternalLoginState(plugin, { profileDir, port, pid: child.pid });
  console.log(`  After login completes, keep that Chrome window open and run: fdcdash login ${plugin.id} --complete\n`);
}

export async function completeExternalChromeLogin(plugin) {
  const sessionFile = path.join(SESSIONS_DIR, plugin.sessionFile);
  const loginState = readExternalLoginState(plugin);
  let imported = false;

  try {
    await importExternalChromeProfile(plugin, sessionFile, loginState);
    imported = true;
  } finally {
    if (imported) {
      clearExternalLoginState(plugin);
      await stopManualChromeByPid(loginState.pid);
      await removeProfileDirSafe(loginState.profileDir);
    }
  }
}

async function waitForBrowserLogin(plugin, ctx, page) {
  const timeoutMs = 10 * 60 * 1000;
  const pollMs = 2000;
  const deadline = Date.now() + timeoutMs;
  let currentPage = page;

  while (Date.now() < deadline) {
    try {
      currentPage = getActivePage(ctx, currentPage);
      if (!currentPage || currentPage.isClosed()) {
        await sleep(pollMs);
        continue;
      }

      if (plugin.verifySession) {
        const ok = await plugin.verifySession(currentPage).catch(() => false);
        if (ok) return true;
      } else {
        const finalUrl = currentPage.url();
        const finalTitle = await currentPage.title().catch(() => '');
        if (!authLooksBlocked(finalUrl, finalTitle)) {
          return true;
        }
      }
    } catch {
      // Keep polling while the user is completing the auth flow.
    }

    await sleep(pollMs);
  }

  return false;
}

/**
 * Headed login: open loginUrl, wait for Enter, optionally verify via verifyUrl, save storage state.
 * @param {object} plugin — plugin module default export (`loginUrl`, `sessionFile`, optional `verifyUrl`, `name`)
 * @param {object} [options] — optional `ask` prompt function when the caller owns readline.
 */
export async function performHeadedLogin(plugin, options = {}) {
  const askUser = options.ask || getAsk();
  const interactivePrompt = process.stdin.isTTY && typeof options.ask === 'function';
  const sessionFile = path.join(SESSIONS_DIR, plugin.sessionFile);
  const hint = plugin.loginHint || `Log in to ${plugin.name} in the browser window, then press Enter here`;
  const profileDir = mkdtempSync(path.join(os.tmpdir(), 'fdcdash-login-'));

  console.log(`\n  ${plugin.name} — ${plugin.loginUrl}`);
  console.log('  ─────────────────────────────────────────\n');

  if (plugin.manualLogin === 'external-chrome') {
    const port = await allocatePort();
    console.log(`  ${hint}`);
    console.log('  Opening a normal Chrome window for manual sign-in...\n');

    const chromeChild = openManualChrome(profileDir, plugin.loginUrl, port);
    writeExternalLoginState(plugin, { profileDir, port, pid: chromeChild.pid });
    await askUser('  Press Enter when ready to save this session to FDCDash → ');

    let imported = false;
    try {
      await importExternalChromeProfile(plugin, sessionFile, { profileDir, port });
      imported = true;
    } finally {
      if (imported) {
        clearExternalLoginState(plugin);
        await stopManualChromeByPid(chromeChild.pid);
        await removeProfileDirSafe(profileDir);
      }
    }
    return;
  }

  let ctx;
  try {
    const launchOptions = getBrowserLaunchOptions(false);
    ctx = await chromium.launchPersistentContext(profileDir, {
      ...launchOptions,
      args: [],
      locale: 'en-US',
      viewport: { width: 1280, height: 800 },
    });
  } catch (error) {
    console.error(`  Could not launch Chrome for ${plugin.name}.`);
    console.error('  Install Google Chrome or set CHROME_PATH to your Chrome executable.');
    throw error;
  }

  const page = ctx.pages()[0] || await ctx.newPage();

  await page.goto(plugin.loginUrl);
  if (interactivePrompt) {
    await askUser(`  ${hint} → `);
  } else {
    console.log(`  ${hint}`);
    console.log('  Waiting for the browser session to become authenticated...\n');
    const ok = await waitForBrowserLogin(plugin, ctx, page);
    if (!ok) {
      await ctx.close().catch(() => {});
      rmSync(profileDir, { recursive: true, force: true });
      throw new Error(`Timed out waiting for ${plugin.name} login to complete`);
    }
  }

  const verifyUrl = plugin.verifyUrl;
  if (verifyUrl) {
    try {
      const finalPage = getActivePage(ctx, page);
      await finalPage.goto(verifyUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await sleep(1500);
      const finalUrl = finalPage.url();
      const finalTitle = await finalPage.title();
      if (authLooksBlocked(finalUrl, finalTitle)) {
        console.log('  ⚠ Still on a login screen. If Google blocks Claude, rerun after closing automation-heavy browsers.');
      } else {
        console.log('  ✓ Logged in');
      }
    } catch {
      console.log('  ⚠ Could not verify — saving session anyway');
    }
  }

  await ctx.storageState({ path: sessionFile });
  await ctx.close();
  rmSync(profileDir, { recursive: true, force: true });
  console.log(`  Session saved → sessions/${plugin.sessionFile}\n`);
}

export async function importPluginById(rootDir, id) {
  const pluginPath = path.join(rootDir, 'plugins', `${id}.js`);
  const mod = await import(pathToFileURL(pluginPath).href);
  return mod.default;
}

/**
 * Re-login one subscription that is already listed in `subscriptions.json`.
 */
export async function runLoginForActiveSubscription(rootDir, pluginId, options = {}) {
  if (!pluginId) {
    console.error('Usage: fdcdash login <plugin-id>\n');
    process.exit(1);
  }
  const ids = readSubscriptionIds();
  if (!ids.includes(pluginId)) {
    console.error(`Not in active subscriptions: ${pluginId}\nRun: fdcdash list\n`);
    process.exit(1);
  }
  const plugin = await importPluginById(rootDir, pluginId);
  if (plugin.manualLogin === 'external-chrome' && !process.stdin.isTTY) {
    if (options.complete) {
      await completeExternalChromeLogin(plugin);
    } else {
      await performExternalChromeLogin(plugin);
    }
    return;
  }
  await performHeadedLogin(plugin);
  closeLoginReadline();
}
