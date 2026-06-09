// FDCDash tray gadget — Electron main process (CommonJS).
//
// Lives in the Windows notification area. Clicking the tray icon pops up a
// compact panel anchored bottom-right that renders the same Pace Preview as the
// terminal dashboard, read from ~/.fdcdash/cache.json. It is a lightweight
// VIEWER: it never scrapes — `fdcdash --watch` (or `fdcdash`) keeps the cache
// fresh and the gadget reloads from it (auto every 5 min + on open + on demand).
//
// The engine is ESM; this file is CJS and loads it via dynamic import().

const { app, Tray, Menu, BrowserWindow, ipcMain, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// Shared engine + plugins live in lib/ and plugins/. In a packaged build they
// ship as extraResources (process.resourcesPath); in dev they are one dir up.
const ENGINE_BASE = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
const ENGINE_URL = pathToFileURL(path.join(ENGINE_BASE, 'lib', 'engine.js')).href;
const ICON_PATH = path.join(__dirname, 'assets', 'icon.png');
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
      .catch(() => []);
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

// Read the shared cache and turn it into Pace Preview rows. No scraping.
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
        win.webContents.send('do-reload');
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

    // On first run of an installed build, enable launch-at-login (once). The
    // user can change it later from the tray menu; we don't override that.
    if (app.isPackaged) {
      try {
        const flag = path.join(app.getPath('userData'), '.autostart-initialized');
        if (!fs.existsSync(flag)) {
          app.setLoginItemSettings({ openAtLogin: true });
          fs.writeFileSync(flag, '1');
        }
      } catch {
        // best-effort
      }
    }
  });

  // Tray app: keep running after the popup is hidden.
  app.on('window-all-closed', () => {});
}
