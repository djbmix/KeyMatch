const { app, BrowserWindow, ipcMain, dialog, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Readable } = require('stream');
const { suggest } = require('./lib/suggest');
const serato = require('./lib/serato');
const scan = require('./lib/scan');

const REPO = 'djbmix/KeyMatch';
const APPS = [['SERATO', /Serato DJ/i], ['REKORDBOX', /rekordbox/i], ['TRAKTOR', /Traktor/i], ['VIRTUALDJ', /VirtualDJ/i], ['DJAY', /djay/i]];
const DEFAULT_SERATO = path.join(os.homedir(), 'Music', '_Serato_');

let win, dragIcon;
let cfg = { libs: [], range: 0.10, limit: 10, disabled: [], autoUpdate: true, init: false };
let loaded = new Map(), infos = [], byPath = new Map(), lib = [], genres = [], stamps = '';
let currentPath = null, history = [], apps = [], update = null, building = false, tick = 0, lastSeen = '';

// ---- Análisis de tonalidad en segundo plano (para temas sin tonalidad en Serato) ----
const keyFile = () => path.join(app.getPath('userData'), 'keys.json');
let keyCache = {}, az = null, azReady = false, azQueue = [], azActive = 0, azDone = 0, azTotal = 0, azDirty = 0;
const azInflight = new Set();
const saveKeys = () => { try { fs.writeFileSync(keyFile(), JSON.stringify(keyCache)); } catch (_) {} };

function applyKeys() {
  for (const t of byPath.values()) if (!t.key && keyCache[t.path] && keyCache[t.path].key) t.key = keyCache[t.path].key;
}

function queueAnalysis() {
  const need = [...byPath.values()].filter((t) => !t.key && t.bpm && !(t.path in keyCache) && !azInflight.has(t.path)).map((t) => t.path);
  if (!need.length) return;
  azQueue = need;
  azTotal = azDone + need.length + azInflight.size;
  if (!az || az.isDestroyed()) {
    azReady = false;
    az = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } });
    az.loadFile('renderer/analyzer.html');
    az.webContents.once('did-finish-load', () => { azReady = true; pumpAnalysis(); });
  } else pumpAnalysis();
}

function pumpAnalysis() {
  if (!azReady || !az || az.isDestroyed()) return;
  while (azActive < 3 && azQueue.length) {
    const p = azQueue.shift();
    azActive++;
    azInflight.add(p);
    az.webContents.send('job', { path: p });
  }
  send('analysis', { running: true, done: azDone, total: azTotal });
  if (!azQueue.length && !azActive) {
    saveKeys();
    refresh();
    send('analysis', { running: false, done: azDone, total: azTotal });
    azDone = 0; azTotal = 0;
    az.destroy();
    az = null;
  }
}

const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
const saveCfg = () => { try { fs.writeFileSync(cfgFile(), JSON.stringify(cfg)); } catch (_) {} };
const send = (ch, d) => win && !win.isDestroyed() && win.webContents.send(ch, d);
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const seratoStamps = () => cfg.libs.filter((l) => l.kind === 'serato').map((l) => serato.stamp(l.path)).join('|');

// Crate "madre" que contiene tus géneros (ej. "Back Up - RestoBar"): sus subcrates pasan a ser los géneros.
function pickRoot(all, choice) {
  if (choice === 'none') return '';
  if (choice && choice !== 'auto') return choice;
  const n = {};
  all.filter((c) => c.parts.length > 1).forEach((c) => { n[c.parts[0]] = (n[c.parts[0]] || 0) + 1; });
  const best = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  return best && n[best] >= 3 && n[best] >= 0.6 * all.length ? best : '';
}

async function loadLib(l, force) {
  if (!force && loaded.has(l.path)) return loaded.get(l.path);
  let data;
  if (!fs.existsSync(l.path)) data = { offline: true, tracks: [], crates: [] };
  else if (l.kind === 'serato') data = serato.loadSerato(l.path);
  else {
    const cache = path.join(app.getPath('userData'), 'cache-' + crypto.createHash('md5').update(l.path).digest('hex') + '.json');
    data = await scan.scanFolder(l.path, cache, (p) => send('progress', { path: l.path, ...p }));
  }
  loaded.set(l.path, data);
  return data;
}

async function rebuild(force = []) {
  if (building) return;
  building = true;
  try {
    const merged = new Map(), gset = new Set();
    infos = [];
    for (const l of cfg.libs) {
      let data;
      try { data = await loadLib(l, force.includes(l.path)); } catch (e) { data = { error: true, tracks: [], crates: [] }; }
      const rootName = pickRoot(data.crates, l.root);
      const crates = data.crates
        .map((c) => (rootName && c.parts[0] === rootName ? { ...c, parts: c.parts.slice(1) } : c))
        .filter((c) => c.parts.length);
      const mine = new Map();
      for (const t of data.tracks) {
        let m = merged.get(t.path);
        if (!m) { m = { ...t, crates: [], hay: norm(t.title + ' ' + t.artist) }; merged.set(t.path, m); }
        mine.set(t.path, m);
      }
      for (const c of crates) {
        gset.add(c.parts[0]);
        for (const p of c.paths) { const m = mine.get(p); if (m) m.crates.push(c.parts); }
      }
      infos.push({
        path: l.path, name: l.name, kind: l.kind, root: l.root || 'auto', rootName,
        tops: [...new Set(data.crates.filter((c) => c.parts.length > 1).map((c) => c.parts[0]))].sort(),
        count: data.tracks.length, noData: data.tracks.filter((t) => !t.key || !t.bpm).length,
        status: data.offline ? 'offline' : data.error ? 'error' : 'ok',
      });
    }
    byPath = merged;
    applyKeys();
    lib = [...merged.values()].filter((t) => t.key && t.bpm);
    lib.forEach((t) => { t.inLib = true; });
    genres = [...gset].sort((a, b) => a.localeCompare(b));
    stamps = seratoStamps();
  } finally {
    building = false;
  }
  pushState();
  refresh();
  queueAnalysis();
}

function pushState() {
  send('state', {
    version: app.getVersion(), libs: infos, apps, genres, total: byPath.size, update,
    noBpm: [...byPath.values()].filter((t) => !t.bpm).length,
    settings: { range: cfg.range, limit: cfg.limit, disabled: cfg.disabled, autoUpdate: cfg.autoUpdate },
    history: history.map((p) => byPath.get(p)).filter(Boolean).map((t) => ({ path: t.path, title: t.title, key: t.key, bpm: t.bpm })),
  });
}

function refresh() {
  if (!currentPath) return;
  const t = byPath.get(currentPath);
  if (!t) return send('missing', { name: path.basename(currentPath) });
  send('now', suggest(t, lib, {
    range: cfg.range, limit: cfg.limit, disabled: new Set(cfg.disabled), ok: (p) => fs.existsSync(p),
  }));
}

function setCurrent(p) {
  currentPath = p;
  if (history[history.length - 1] !== p) history = [...history, p].slice(-12);
  pushState();
  refresh();
}

function detectApps() {
  execFile('ps', ['-axo', 'comm='], (err, out) => {
    if (err) return;
    const now = APPS.filter(([, re]) => re.test(out)).map(([n]) => n);
    if (now.join() !== apps.join()) { apps = now; pushState(); }
  });
}

// ---- Actualizaciones (GitHub Releases) ----
const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

async function checkUpdate(manual) {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { 'User-Agent': 'KeyMatch', Accept: 'application/vnd.github+json' },
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const v = String(j.tag_name || '').replace(/^v/, '');
    const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
    const asset = (j.assets || []).find((a) => a.name.endsWith('.dmg') && a.name.includes(arch));
    update = v && asset && newer(v, app.getVersion()) ? { version: v, url: asset.browser_download_url } : null;
    send('update', { checked: true, manual, error: '' });
  } catch (e) {
    send('update', { checked: false, manual, error: 'No pude consultar GitHub (¿el repositorio es público?).' });
  }
  pushState();
}

async function installUpdate() {
  if (!update) return;
  try {
    send('update', { downloading: true });
    const dest = path.join(app.getPath('temp'), `KeyMatch-${update.version}.dmg`);
    const r = await fetch(update.url, { headers: { 'User-Agent': 'KeyMatch' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    await new Promise((res, rej) => {
      const ws = fs.createWriteStream(dest);
      Readable.fromWeb(r.body).pipe(ws).on('finish', res).on('error', rej);
    });
    await shell.openPath(dest);
    setTimeout(() => app.quit(), 1500); // se cierra para que puedas reemplazar la app arrastrándola
  } catch (e) {
    send('update', { downloading: false, error: 'No se pudo descargar la actualización.' });
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 860, minWidth: 980, minHeight: 680,
    backgroundColor: '#050a1a', titleBarStyle: 'hiddenInset',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.loadFile('renderer/index.html');
  win.webContents.on('did-finish-load', async () => {
    await rebuild();
    detectApps();
    if (cfg.autoUpdate) setTimeout(() => checkUpdate(false), 4000);
  });
}

app.whenReady().then(() => {
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(cfgFile(), 'utf8')) }; } catch (_) {}
  try { keyCache = JSON.parse(fs.readFileSync(keyFile(), 'utf8')); } catch (_) {}
  if (!cfg.init) {
    cfg.init = true;
    if (fs.existsSync(DEFAULT_SERATO)) cfg.libs.push({ path: DEFAULT_SERATO, kind: 'serato', name: 'Serato (esta Mac)', root: 'auto' });
    saveCfg();
  }
  dragIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 48 });
  createWindow();
  setInterval(() => {
    detectApps();
    if (++tick % 4 === 0 && !building) {
      const s = seratoStamps();
      // espera a que Serato termine de escribir antes de releer (evita trabajo repetido)
      if (s !== stamps && s === lastSeen) rebuild(cfg.libs.filter((l) => l.kind === 'serato').map((l) => l.path));
      lastSeen = s;
    }
    if (tick % 7200 === 0 && cfg.autoUpdate) checkUpdate(false); // cada ~6 horas
  }, 3000);
});

ipcMain.handle('add-libs', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openDirectory', 'multiSelections'], defaultPath: path.join(os.homedir(), 'Music'),
    message: 'Elige la carpeta de tu back up (con _Serato_ o con tu música)',
  });
  if (r.canceled) return;
  for (const f of r.filePaths) {
    const sd = serato.findSeratoDir(f);
    const entry = sd
      ? { path: sd, kind: 'serato', name: sd === DEFAULT_SERATO ? 'Serato (esta Mac)' : path.basename(path.dirname(sd)) || path.basename(sd), root: 'auto' }
      : { path: f, kind: 'folder', name: path.basename(f), root: 'auto' };
    if (!cfg.libs.some((l) => l.path === entry.path)) cfg.libs.push(entry);
  }
  saveCfg();
  await rebuild();
});
ipcMain.on('remove-lib', async (_e, p) => { cfg.libs = cfg.libs.filter((l) => l.path !== p); loaded.delete(p); saveCfg(); await rebuild(); });
ipcMain.on('rescan', (_e, p) => rebuild([p]));
ipcMain.on('lib-root', async (_e, p, root) => {
  const l = cfg.libs.find((x) => x.path === p);
  if (l) { l.root = root; cfg.disabled = []; saveCfg(); await rebuild(); }
});
ipcMain.on('setting', (_e, k, v) => {
  if (!['range', 'limit', 'disabled', 'autoUpdate'].includes(k)) return;
  cfg[k] = v;
  saveCfg();
  pushState();
  refresh();
});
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
ipcMain.on('set-current', (_e, p) => setCurrent(p));
ipcMain.on('drag', (e, p) => {
  try { e.sender.startDrag({ file: p, icon: dragIcon }); } catch (_) { return; }
  setTimeout(() => setCurrent(p), 250); // el tema arrastrado pasa a ser el actual
});
ipcMain.on('history-clear', () => { history = []; pushState(); });
ipcMain.on('job-result', (_e, { path: p, key }) => {
  azActive--;
  azInflight.delete(p);
  azDone++;
  keyCache[p] = { key: key || null };
  const t = byPath.get(p);
  if (t && key) {
    t.key = key;
    if (t.bpm && !t.inLib) { t.inLib = true; lib.push(t); }
  }
  if (++azDirty >= 25) { saveKeys(); azDirty = 0; refresh(); }
  pumpAnalysis();
});
app.on('before-quit', saveKeys);
ipcMain.on('check-update', () => checkUpdate(true));
ipcMain.on('install-update', installUpdate);
app.on('window-all-closed', () => app.quit());
