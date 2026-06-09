# FDCDash gadget (Windows tray)

A lightweight system-tray version of the FDCDash terminal dashboard. It lives in
the notification area (bottom-right). Click the tray icon to pop up a compact
panel — anchored just above the tray — showing the same **Pace Preview** the
terminal renders, read from the shared `~/.fdcdash/cache.json`.

## How it works

- **Viewer, not a scraper.** The panel reads the cache the terminal dashboard
  writes and renders it with the shared engine — it does **not** scrape. Keep
  the data fresh by running `fdcdash --watch` (or `fdcdash`); the gadget reloads
  from the cache automatically every 5 minutes, when you open it, and when you
  click the ⟳ button. `gadget/main.js` dynamically imports
  [`lib/engine.js`](../lib/engine.js) and calls `readCache()` +
  `buildPacePreviewRows()`; the renderer is a direct HTML port of
  `dashboard.js`'s `renderPaceRows()` (same green/orange/red semantics).
- **No Playwright in the gadget.** `lib/browser.js` loads Playwright lazily (only
  when a scrape runs), so the viewer — and the packaged build — never pull it in.
- **Tray behaviour.** Left-click toggles the panel; it hides on click-away or
  `Esc`. Right-click gives **Refresh now**, **Launch at login**, and **Quit**.
- **Header** shows `updated <time> · <N>min ago`; each row shows the signed pace
  delta (`+` ahead / `−` behind) and `used% · resets · cycle%` under the bar.

## Run from source (dev)

```sh
cd gadget
npm install        # Electron (+ electron-builder for packaging)
npm start          # tray icon appears bottom-right
```

## Build a standalone app

The portable build works on any machine:

```sh
cd gadget
npm run pack        # -> gadget/dist/win-unpacked/   (run "FDCDash Gadget.exe")
```

`lib/` and `plugins/` are bundled as `extraResources`, alongside a
`{"type":"module"}` `package.json` so Node loads them as ESM. No Playwright is
included — the viewer never scrapes. To distribute, zip the folder (PowerShell):

```powershell
Compress-Archive 'dist/win-unpacked/*' 'dist/FDCDash-Gadget-win-x64.zip' -Force
```

Extract anywhere and run the exe; on first launch it enables **Launch at login**
(toggle later from the tray menu).

### One-click installer (optional)

`npm run dist` builds an NSIS installer. Note: electron-builder's signing cache
extracts macOS symlinks that Windows blocks unless **Developer Mode** is on
(Settings → Privacy & security → For developers) or the build runs as admin.
With that enabled, `CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist` produces an
unsigned installer in `gadget/dist/`. The `--dir`/`pack` build above is not
affected and works without Developer Mode.

## Regenerate the tray / app icons

```sh
npm run make-icon  # rewrites assets/icon.png (32px) and assets/icon-256.png (256px)
```
