// FDCDash tray gadget — Electron main process (CommonJS).
//
// Lives in the Windows notification area. Clicking the tray icon pops up a
// compact panel anchored bottom-right that renders the same Pace Preview as the
// terminal dashboard, sourced from ~/.fdcdash/cache.json. A Refresh reuses the
// shared scrape engine (lib/engine.js) and writes back to the same cache, so the
// CLI and the gadget stay in sync.
//
// The engine is ESM; this file is CJS and loads it via dynamic import().

const { app, Tray, Menu, BrowserWindow, ipcMain, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const ENGINE_URL = pathToFileURL(path.join(__dirname, '..', 'lib', 'engine.js')).href;
const ICON_PATH = path.join(__dirname, 'assets', 'icon.png');
const STALE_MS = 10 * 60 * 1000; // refresh-on-open if the cache is older than this
const MARGIN = 8;

let enginePromise = null;
let pluginsPromise = null;
let tray = null;
let win = null;

function getEngine() {
  if (!enginePromise) enginePromise = import(ENGINE_URL);
  return enginePromise;
}

async function getPlugins() {
  const e = await getEngine();
  if (!pluginsPromise) {
    pluginsPromise = e
      .loadActivePlugins()
      .then((r) => r.plugins)
      .catch((err) => {
        console.error('[gadget] loadActivePlugins failed:', err);
        return [];
      });
  }
  return pluginsPromise;
}

function cacheAgeMs(e) {
  try {
    return Date.now() - fs.statSync(e.CACHE_FILE).mtimeMs;
  } catch {
    return Infinity;
  }
}

async function buildPayload() {
  const e = await getEngine();
  const plugins = await getPlugins();
  const cache = e.readCache() || e.emptyDashboardData();
  const rows = e.buildPacePreviewRows(e.normalizeData(cache), plugins);
  return {
    rows,
    updatedAt: cache.updatedAt || null,
    hasPlugins: plugins.length > 0,
    ageMs: cacheAgeMs(e),
  };
}

async function doRefresh() {
  const e = await getEngine();
  const plugins = await getPlugins();
  if (!plugins.length) return buildPayload();
  const data = await e.scrapeAllData(plugins);
  const rows = e.buildPacePreviewRows(e.normalizeData(data), plugins);
  return { rows, updatedAt: data.updatedAt || null, hasPlugins: true, ageMs: 0 };
}

function createWindow() {
  win = new BrowserWindow({
    width: 320,
    height: 160,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  // Forward renderer console + crashes to the main log (handy while developing).
  win.webContents.on('console-message', (_e, _level, message) => {
    console.log(`[renderer] ${message}`);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('[renderer] gone:', details.reason);
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('blur', () => {
    if (win && !win.webContents.isDevToolsOpened()) win.hide();
  });
}

// Anchor the popup to the bottom-right of the work area (just above the taskbar)
// on whichever display currently holds the cursor / tray.
function positionWindow() {
  const pt = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(pt);
  const wa = display.workArea;
  const { width, height } = win.getBounds();
  const x = Math.round(wa.x + wa.width - width - MARGIN);
  const y = Math.round(wa.y + wa.height - height - MARGIN);
  win.setBounds({ x, y, width, height });
}

function showWindow() {
  positionWindow();
  win.show();
  win.focus();
  win.webContents.send('shown');
}

function toggleWindow() {
  if (win.isVisible()) win.hide();
  else showWindow();
}

function showContextMenu() {
  const menu = Menu.buildFromTemplate([
    {
      label: 'Refresh now',
      click: () => {
        if (!win.isVisible()) showWindow();
        win.webContents.send('do-refresh');
      },
    },
    { type: 'separator' },
    {
      label: 'Launch at login',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
    },
    { label: 'Quit', click: () => app.quit() },
  ]);
  tray.popUpContextMenu(menu);
}

ipcMain.handle('get-rows', async () => {
  try {
    return await buildPayload();
  } catch (err) {
    return { error: err.message, rows: [], hasPlugins: false };
  }
});

ipcMain.handle('refresh', async () => {
  try {
    return await doRefresh();
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.on('resize', (_e, height) => {
  if (!win) return;
  const h = Math.max(80, Math.min(640, Math.round(height)));
  const b = win.getBounds();
  win.setBounds({ x: b.x, y: b.y, width: b.width, height: h });
  positionWindow();
});

ipcMain.on('hide', () => {
  if (win) win.hide();
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) showWindow();
  });

  app.whenReady().then(() => {
    createWindow();
    const icon = nativeImage.createFromPath(ICON_PATH);
    tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
    tray.setToolTip('FDCDash — AI usage');
    tray.on('click', toggleWindow);
    tray.on('right-click', showContextMenu);
    console.log('[gadget] tray ready');

    // Startup self-test: exercises the ESM engine import + plugin load + cache
    // read from inside Electron's main process and logs the outcome.
    buildPayload()
      .then((p) =>
        console.log(
          `[gadget] payload ok — ${p.rows.length} rows, hasPlugins=${p.hasPlugins}, updatedAt=${p.updatedAt}`
        )
      )
      .catch((err) => console.error('[gadget] payload FAILED:', err));

    // Dev-only: capture the rendered popup to a PNG (off unless GADGET_CAPTURE set).
    if (process.env.GADGET_CAPTURE) {
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(process.env.GADGET_CAPTURE, img.toPNG());
          console.log('[gadget] captured ->', process.env.GADGET_CAPTURE);
        } catch (err) {
          console.error('[gadget] capture failed:', err);
        }
      }, 2500);
    }
  });

  // Tray app: keep running after the popup is hidden.
  app.on('window-all-closed', () => {});
}
