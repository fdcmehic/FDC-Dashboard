// Renderer: pulls Pace Preview rows from main and draws them. A direct port of
// dashboard.js renderPaceRows() to HTML, with the same color semantics.

const COLORS = {
  green: '#87d787',
  orange: '#ffaf5f',
  red: '#ff5f5f',
};
const STALE_MS = 5 * 60 * 1000;

// Mirror of paceColor() in dashboard.js — color by usage-vs-cycle delta.
function paceColor(delta) {
  if (delta > 15) return COLORS.red;
  if (delta > 5) return COLORS.orange;
  return COLORS.green;
}

const rowsEl = document.getElementById('rows');
const updatedEl = document.getElementById('updated');
const statusEl = document.getElementById('status');
const refreshBtn = document.getElementById('refresh');

let busy = false;
let cacheWrittenAt = null;
let updatedAtStr = null;

// "updated <time> · <N>min ago" — the age ticks live between fetches.
function agoStr(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '';
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + 'min ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ago';
  return Math.floor(h / 24) + 'd ago';
}

function renderUpdated() {
  if (!updatedAtStr) {
    updatedEl.textContent = '';
    return;
  }
  const ago = cacheWrittenAt != null ? agoStr(Date.now() - cacheWrittenAt) : '';
  updatedEl.textContent = ago ? `updated ${updatedAtStr} · ${ago}` : `updated ${updatedAtStr}`;
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function renderRow(row) {
  const delta = row.usedPct - row.elapsedPct;
  const color = paceColor(delta);

  const wrap = el('div', 'row');
  if (row.label === 'Overall') wrap.classList.add('overall');

  // Line 1: label · bar · signed pace delta (+ = ahead, - = behind)
  const top = el('div', 'row-top');
  top.appendChild(el('span', 'row-label', row.label));

  const track = el('div', 'bar');
  const fill = el('div', 'bar-fill');
  fill.style.width = Math.max(0, Math.min(100, row.usedPct)) + '%';
  fill.style.background = color;
  track.appendChild(fill);
  top.appendChild(track);

  const pace = el('span', 'row-pace', (delta > 0 ? '+' : '') + Math.round(delta) + '%');
  pace.style.color = color;
  top.appendChild(pace);
  wrap.appendChild(top);

  // Caption under the bar: used% · reset · cycle% (no inline labels)
  const meta = el('div', 'row-meta');
  let text = `${row.usedPct}%`;
  if (row.resetText) text += ` · ${row.resetText}`;
  text += ` · cycle ${row.elapsedPct}%`;
  meta.appendChild(el('span', 'meta-main', text));
  if (row.staleError) meta.appendChild(el('span', 'pill-stale', 'stale'));
  wrap.appendChild(meta);

  return wrap;
}

function render(payload) {
  rowsEl.innerHTML = '';

  if (payload.error) {
    updatedAtStr = null;
    renderUpdated();
    rowsEl.appendChild(el('div', 'empty', payload.error));
    syncHeight();
    return;
  }

  updatedAtStr = payload.updatedAt || null;
  cacheWrittenAt = Date.now() - (Number.isFinite(payload.ageMs) ? payload.ageMs : 0);
  renderUpdated();

  if (!payload.hasPlugins) {
    rowsEl.appendChild(el('div', 'empty', 'Run  fdcdash add  to get started'));
    syncHeight();
    return;
  }

  const all = payload.rows || [];
  const hasRows = all.some((r) => !r.spacer && !r.summarySpacer);
  if (!hasRows) {
    rowsEl.appendChild(el('div', 'empty', 'No data yet — click Refresh'));
    syncHeight();
    return;
  }

  for (const row of all) {
    if (row.summarySpacer) {
      rowsEl.appendChild(el('div', 'divider'));
      continue;
    }
    if (row.spacer) {
      rowsEl.appendChild(el('div', 'spacer'));
      continue;
    }
    rowsEl.appendChild(renderRow(row));
  }
  console.log('rendered ' + all.filter((r) => !r.spacer && !r.summarySpacer).length + ' rows');
  syncHeight();
}

window.addEventListener('error', (e) => {
  console.log('app error: ' + e.message + ' @' + e.filename + ':' + e.lineno);
});

// Report the rendered height so main can size the window snugly.
function syncHeight() {
  requestAnimationFrame(() => {
    const panel = document.getElementById('panel');
    const h = Math.ceil(panel.getBoundingClientRect().height) + 16;
    window.gadget.resize(h);
  });
}

async function load() {
  try {
    const p = await window.gadget.getRows();
    render(p);
    if (p.hasPlugins && (p.ageMs == null || p.ageMs > STALE_MS)) refresh();
  } catch (e) {
    render({ error: String(e) });
  }
}

async function refresh() {
  if (busy) return;
  busy = true;
  statusEl.textContent = 'Refreshing…';
  refreshBtn.disabled = true;
  try {
    const r = await window.gadget.refresh();
    if (r && r.error) {
      statusEl.textContent = r.error;
    } else {
      render(r);
      statusEl.textContent = '';
    }
  } catch (e) {
    statusEl.textContent = String(e);
  } finally {
    busy = false;
    refreshBtn.disabled = false;
  }
}

refreshBtn.addEventListener('click', refresh);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.gadget.hide();
});
window.gadget.onShown(load);
window.gadget.onDoRefresh(refresh);
load();

// Keep the "… ago" label live, and auto-refresh the data every 5 minutes.
setInterval(renderUpdated, 30000);
setInterval(refresh, 5 * 60 * 1000);
