const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { suggest } = require('./lib/suggest');
const serato = require('./lib/serato');

let win, dragIcon;
let dirs = [], byPath = new Map(), lib = [], stamp = '';
let currentPath = null, lastPath = null, ready = false, tick = 0;
let cfg = { range: 0.10, disabled: [], extra: [], root: 'auto' };
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Crate "madre" que contiene tus géneros (ej. "Back Up - RestoBar"): sus subcrates pasan a ser los géneros.
function pickRoot(all) {
  if (cfg.root === 'none') return '';
  if (cfg.root !== 'auto') return cfg.root;
  const n = {};
  all.filter((c) => c.parts.length > 1).forEach((c) => { n[c.parts[0]] = (n[c.parts[0]] || 0) + 1; });
  const best = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  return best && n[best] >= 3 && n[best] >= 0.6 * all.length ? best : '';
}

const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
const saveCfg = () => { try { fs.writeFileSync(cfgFile(), JSON.stringify(cfg)); } catch (_) {} };
const send = (ch, d) => win && !win.isDestroyed() && win.webContents.send(ch, d);

function reload() {
  const data = serato.load(cfg.extra);
  dirs = data.dirs;
  const rootName = pickRoot(data.crates);
  const crates = data.crates
    .map((c) => (rootName && c.parts[0] === rootName ? { ...c, parts: c.parts.slice(1) } : c))
    .filter((c) => c.parts.length);
  byPath = new Map(data.tracks.map((t) => [t.path, { ...t, crates: [], hay: norm(t.title + ' ' + t.artist) }]));
  for (const c of crates) {
    for (const p of c.paths) {
      const t = byPath.get(p);
      if (t) t.crates.push(c.parts);
    }
  }
  lib = [...byPath.values()].filter((t) => t.key && t.bpm);
  stamp = serato.stamp(dirs);
  ready = true;
  const genres = [...new Set(crates.map((c) => c.parts[0]))].sort((a, b) => a.localeCompare(b));
  send('library', {
    found: dirs.length > 0, dirs: dirs.map((d) => d.dir), count: byPath.size,
    noData: byPath.size - lib.length, genres, rootCfg: cfg.root, rootName,
    tops: [...new Set(data.crates.filter((c) => c.parts.length > 1).map((c) => c.parts[0]))].sort(), disabled: cfg.disabled, range: cfg.range,
  });
  refresh();
}

function refresh() {
  if (!currentPath) return;
  const t = byPath.get(currentPath);
  if (!t) return send('missing', { path: currentPath, name: path.basename(currentPath) });
  send('now', suggest(t, lib, { range: cfg.range, disabled: new Set(cfg.disabled) }));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 800, minWidth: 900, minHeight: 640,
    backgroundColor: '#060b1c', titleBarStyle: 'hiddenInset',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.loadFile('renderer/index.html');
  win.webContents.on('did-finish-load', reload);
}

app.whenReady().then(() => {
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(cfgFile(), 'utf8')) }; } catch (_) {}
  dragIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 48 });
  createWindow();
  setInterval(() => {
    if (!ready) return;
    if (++tick % 5 === 0) {
      const now = serato.findDirs(cfg.extra);
      if (serato.stamp(now) !== stamp) reload();
    }
    const s = serato.latest(dirs);
    send('status', { found: dirs.length > 0, session: !!s });
    if (s && s.path !== lastPath) {
      lastPath = s.path;
      currentPath = s.path;
      refresh();
    }
  }, 2000);
});

ipcMain.on('set-current', (_e, p) => { currentPath = p; refresh(); });
ipcMain.on('set-range', (_e, r) => { cfg.range = r; saveCfg(); refresh(); });
ipcMain.on('set-genres', (_e, off) => { cfg.disabled = off; saveCfg(); refresh(); });
ipcMain.on('set-root', (_e, r) => { cfg.root = r; cfg.disabled = []; saveCfg(); reload(); });
ipcMain.handle('search', (_e, q) => {
  const terms = norm(q || '').split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const out = [];
  for (const t of byPath.values()) {
    if (terms.every((w) => t.hay.includes(w))) {
      out.push({ path: t.path, title: t.title, artist: t.artist, key: t.key, bpm: t.bpm });
      if (out.length >= 8) break;
    }
  }
  return out;
});
ipcMain.on('pin', (_e, on) => win.setAlwaysOnTop(on, 'floating'));
ipcMain.on('drag', (e, p) => e.sender.startDrag({ file: p, icon: dragIcon }));
ipcMain.handle('pick-serato', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openDirectory'], defaultPath: path.join(os.homedir(), 'Music'),
    message: 'Elige la carpeta _Serato_',
  });
  if (!r.canceled && r.filePaths[0]) {
    cfg.extra = [...new Set([...cfg.extra, r.filePaths[0]])];
    saveCfg();
    reload();
  }
});
app.on('window-all-closed', () => app.quit());
