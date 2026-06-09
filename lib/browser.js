import { existsSync, mkdirSync } from 'fs';
import os from 'os';
import path from 'path';

export const FDCDASH_DIR = path.join(os.homedir(), '.fdcdash');
export const SESSIONS_DIR = path.join(FDCDASH_DIR, 'sessions');

mkdirSync(SESSIONS_DIR, { recursive: true });

// Playwright + stealth are loaded lazily — only when a scrape actually runs.
// This keeps importing the module (e.g. for SESSIONS_DIR, or to read paceRows in
// the tray gadget) from pulling Playwright into the process.
let _chromiumPromise = null;
function getChromium() {
  if (!_chromiumPromise) {
    _chromiumPromise = (async () => {
      const pe = await import('playwright-extra');
      const chromium = pe.chromium ?? pe.default?.chromium;
      const sp = await import('puppeteer-extra-plugin-stealth');
      const StealthPlugin = sp.default ?? sp;
      chromium.use(StealthPlugin());
      return chromium;
    })();
  }
  return _chromiumPromise;
}

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const BROWSER_CANDIDATES = {
  win32: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    `${process.env.LOCALAPPDATA}/Microsoft/Edge/Application/msedge.exe`,
    'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
    `${process.env.LOCALAPPDATA}/BraveSoftware/Brave-Browser/Application/brave.exe`,
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
    '/usr/bin/brave-browser',
  ],
};

export function resolveBrowserExecutablePath() {
  if (process.env.CHROME_PATH) {
    return process.env.CHROME_PATH;
  }

  const candidates = BROWSER_CANDIDATES[process.platform] ?? [];
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }

  return null;
}

function sessionPath(file) {
  const p = path.join(SESSIONS_DIR, file);
  if (!existsSync(p)) {
    const pluginId = file.replace(/\.json$/i, '');
    throw new Error(`Session missing: sessions/${file}\nRun: fdcdash login ${pluginId}`);
  }
  return p;
}

function isAuthRedirect(url) {
  return /accounts\.google\.com|github\.com\/login|authenticator\.cursor\.sh|\/login\b|\/signin\b/i.test(url);
}

export function getBrowserLaunchOptions(headless = false) {
  const options = {
    headless,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--disable-infobars',
    ],
  };

  const executablePath = resolveBrowserExecutablePath();
  if (executablePath) {
    options.executablePath = executablePath;
    return options;
  }

  // No system browser found — fall back to Playwright's bundled Chromium.
  return options;
}

export async function createContext(browser, { storageState } = {}) {
  const contextOptions = {
    userAgent: DEFAULT_USER_AGENT,
    viewport: { width: 1280, height: 800 },
    locale: 'en-US',
  };

  if (storageState) {
    contextOptions.storageState = storageState;
  }

  const ctx = await browser.newContext(contextOptions);
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });
  return ctx;
}

export async function ensureAuthenticated(page, serviceName) {
  const url = page.url();
  const title = await page.title().catch(() => '');
  const bodyText = await page.locator('body').innerText({ timeout: 5000 }).catch(() => '');
  const fingerprint = `${title}\n${bodyText}`;

  if (/just a moment|security verification|enable javascript and cookies to continue/i.test(fingerprint)) {
    throw new Error(`${serviceName} is blocked by Cloudflare bot protection. Re-run: fdcdash login for this subscription`);
  }
  if (isAuthRedirect(url)) {
    throw new Error(`${serviceName} session expired. Re-run: fdcdash login <plugin-id>`);
  }
  if (/sign in|log in|continue with google/i.test(fingerprint)) {
    throw new Error(`${serviceName} needs a fresh login. Re-run: fdcdash login <plugin-id>`);
  }
}

export async function withPage(sessionFile, serviceName, fn) {
  const pwChromium = await getChromium();
  const browser = await pwChromium.launch(getBrowserLaunchOptions(true));
  const ctx = await createContext(browser, { storageState: sessionPath(sessionFile) });
  const page = await ctx.newPage();
  try {
    return await fn(page, () => ensureAuthenticated(page, serviceName));
  } finally {
    await browser.close();
  }
}
