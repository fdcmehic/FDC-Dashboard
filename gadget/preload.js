// Bridges the renderer to the main process. No Node in the renderer.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gadget', {
  // Pull the current cache as Pace Preview rows.
  getRows: () => ipcRenderer.invoke('get-rows'),
  // Trigger a live scrape via the shared engine; resolves to fresh rows.
  refresh: () => ipcRenderer.invoke('refresh'),
  // Main fires this each time the popup is shown.
  onShown: (cb) => ipcRenderer.on('shown', () => cb()),
  // Main fires this for the tray "Refresh now" menu item.
  onDoRefresh: (cb) => ipcRenderer.on('do-refresh', () => cb()),
  // Tell main the measured content height so it can size the window.
  resize: (height) => ipcRenderer.send('resize', height),
  // Hide the popup (Esc).
  hide: () => ipcRenderer.send('hide'),
});
