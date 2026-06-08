# FDCDash gadget (Windows tray)

A lightweight system-tray version of the FDCDash terminal dashboard. It lives in
the notification area (bottom-right). Click the tray icon to pop up a compact
panel — anchored just above the tray — showing the same **Pace Preview** the
terminal renders, sourced from the shared `~/.fdcdash/cache.json`.

## How it works

- **Same data, repackaged.** The panel reads the cache the terminal dashboard
  already writes and renders it with the shared engine — no second scraper.
  `gadget/main.js` dynamically imports [`../lib/engine.js`](../lib/engine.js) and
  calls `readCache()` + `buildPacePreviewRows()`. The renderer is a direct HTML
  port of `dashboard.js`'s `renderPaceRows()` (same green/orange/red semantics).
- **Refresh reuses the engine.** The panel's **⟳ Refresh** button (and the tray
  **Refresh now** menu item) call the same `scrapeAllData()` the CLI uses and
  write back to the same cache, so the terminal and gadget stay in sync. The
  panel also refreshes automatically on open if the cache is older than 10 min.
- **Tray behaviour.** Left-click toggles the panel; it hides on click-away or
  `Esc`. Right-click gives **Refresh now**, **Launch at login**, and **Quit**.

## Run it

```sh
cd gadget
npm install        # installs Electron
npm start          # tray icon appears bottom-right
```

The gadget runs from within the repo and uses the repo's `node_modules` (it
shares the plugins and Playwright with the CLI). Make sure you've logged in at
least once via the CLI (`fdcdash add` / `fdcdash login <id>`) so there are
sessions to scrape on Refresh.

## Regenerate the tray icon

```sh
npm run make-icon  # rewrites assets/icon.png
```

## Packaging (later)

Producing a standalone `.exe` (so it runs without `npm start`) is a follow-on:
add `electron-builder` and a `build` block here, then `npx electron-builder
--win`. The main wrinkle is bundling Playwright's browser; until then, launch via
`npm start` (optionally with the tray's **Launch at login** enabled).
