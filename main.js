const { app, BrowserWindow, ipcMain, dialog, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Readable } = require('stream');
const { suggest } = require('./lib/suggest');
const serato = require('./lib/serato');
const s4 = require('./lib/serato4');
const scan = require('./lib/scan');
const rb = require('./lib/rekordbox');

const REPO = 'djbmix/KeyMatch';
const APPS = [['SERATO', /Serato DJ/i], ['REKORDBOX', /rekordbox/i], ['TRAKTOR', /Traktor/i], ['VIRTUALDJ', /VirtualDJ/i], ['DJAY', /djay/i]];
const OLD_SERATO = path.join(os.homedir(), 'Music', '_Serato_');
const S4 = { path: 'serato4', kind: 'serato4', name: 'Serato DJ Pro 4 (automática)', root: 'auto' };

let win, dragIcon;
let cfg = { libs: [], range: 0.10, limit: 10, disabled: [], autoUpdate: true, init: false, sort: 'best' };
let loaded = new Map(), infos = [], byPath = new Map(), lib = [], genres = [], stamps = '';
let currentPath = null, history = [], apps = [], update = null, building = false, tick = 0, lastSeen = '';
let playedSet = new Set(), decks = [], pinned = 0, deckSig = '', stamp4 = '', libStale = false, lastChange = 0, polling = false, s4Error = '';

const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
const saveCfg = () => { try { fs.writeFileSync(cfgFile(), JSON.stringify(cfg)); } catch (_) {} };
const send = (ch, d) => win && !win.isDestroyed() && win.webContents.send(ch, d);
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const fileStamps = () => cfg.libs.filter((l) => l.kind === 'serato' || l.kind === 'rbxml').map((l) => (l.kind === 'serato' ? serato.stamp(l.path) : rb.stamp(l.path))).join('|');

// Crate o carpeta "madre" que contiene tus géneros (ej. "Back Up - RestoBar"): sus hijos pasan a ser los géneros.
function pickRoot(all, choice) {
  if (choice === 'none') return '';
  if (choice && choice !== 'auto') return choice;
  const n = {};
  all.filter((c) => c.parts.length > 1).forEach((c) => { n[c.parts[0]] = (n[c.parts[0]] || 0) + 1; });
  const best = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  return best && n[best] >= 3 && n[best] >= 0.6 * all.length ? best : '';
}

// Género de un tema sin crate: la carpeta de su ruta que coincide con uno de tus géneros
function folderGenre(t, vocab) {
  const dirs = t.dirs || [];
  for (let i = 0; i < dirs.length; i++) {
    const g = vocab.get(dirs[i].toLowerCase());
    if (!g) continue;
    const sub = dirs.slice(i + 1).map((d) => g.subs.get(d.toLowerCase())).find(Boolean);
    return sub ? [g.name, sub] : [g.name];
  }
  const last = dirs[dirs.length - 1];
  return last && !/^\d/.test(last) ? [last] : null;
}

async function loadLib(l, force) {
  if (!force && loaded.has(l.path)) return loaded.get(l.path);
  let data;
  if (l.kind === 'serato4') data = s4.exists() ? await s4.loadLibrary() : { offline: true, tracks: [], crates: [] };
  else if (!fs.existsSync(l.path)) data = { offline: true, tracks: [], crates: [] };
  else if (l.kind === 'serato') data = serato.loadSerato(l.path);
  else if (l.kind === 'rbxml') data = rb.loadXml(l.path);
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
    const merged = new Map(), gset = new Set(), canon = new Map(), byName = new Map();
    const nameKey = (p) => path.basename(p).normalize('NFC').toLowerCase();
    infos = [];
    // Rekordbox se procesa al final: completa lo que le falta a Serato (tonalidad) por nombre de archivo
    for (const l of [...cfg.libs].sort((a, b) => (a.kind === 'rbxml') - (b.kind === 'rbxml'))) {
      let data;
      try {
        data = await loadLib(l, force.includes(l.path));
        if (l.kind === 'serato4') s4Error = '';
      } catch (e) {
        // si falla la lectura se conserva lo que ya estaba cargado (no se borran las sugerencias)
        data = loaded.get(l.path) || { error: true, tracks: [], crates: [] };
        if (l.kind === 'serato4') s4Error = String(e.message || e);
      }
      const rootName = pickRoot(data.crates, l.root);
      const crates = data.crates
        .map((c) => (rootName && c.parts[0] === rootName ? { ...c, parts: c.parts.slice(1) } : c))
        .filter((c) => c.parts.length);
      const mine = new Map();
      for (const t of data.tracks) {
        let m = merged.get(t.path);
        if (!m && l.kind === 'rbxml') m = byName.get(nameKey(t.path)) || null;
        if (!m) { m = { ...t, crates: [], hay: norm(t.title + ' ' + t.artist) }; merged.set(t.path, m); }
        else { if (!m.key && t.key) m.key = t.key; if (!m.bpm && t.bpm) m.bpm = t.bpm; }
        mine.set(t.path, m);
        if (l.kind !== 'rbxml') byName.set(nameKey(t.path), byName.has(nameKey(t.path)) ? null : m); // null = nombre repetido
      }
      const vocab = new Map();
      for (const c of crates) {
        gset.add(c.parts[0]);
        const k = c.parts[0].toLowerCase();
        if (!vocab.has(k)) vocab.set(k, { name: c.parts[0], subs: new Map() });
        if (c.parts[1]) vocab.get(k).subs.set(c.parts[1].toLowerCase(), c.parts[1]);
        for (const p of c.paths) { const m = mine.get(p); if (m) m.crates.push(c.parts); }
      }
      for (const [p, m] of mine) {
        const g = folderGenre(m, vocab);
        if (g) { const k = g[0].toLowerCase(); if (!canon.has(k)) canon.set(k, g[0]); g[0] = canon.get(k); } // "Bachata" y "BACHATA" son el mismo género
        if (g && !m.crates.some((c) => c[0] === g[0] && (c[1] || '') === (g[1] || ''))) { m.crates.push(g); gset.add(g[0]); }
      }
      infos.push({
        path: l.path, name: l.name, kind: l.kind, rootName, count: data.tracks.length,
        status: data.offline ? 'offline' : data.error ? 'error' : 'ok',
      });
    }
    byPath = merged;
    lib = [...merged.values()].filter((t) => t.key && t.bpm);
    genres = [...gset].sort((a, b) => a.localeCompare(b));
    stamps = fileStamps();
  } finally {
    building = false;
  }
  pushState();
  refresh();
}

const refDeck = () => (decks.length ? decks.find((d) => d.deck === pinned) || decks.reduce((a, b) => (b.st > a.st ? b : a)) : null);

function pushState() {
  const all = [...byPath.values()];
  const ref = refDeck();
  send('state', {
    version: app.getVersion(), libs: infos, apps, genres, total: byPath.size, update, s4Error, rbInstalled: rb.installed(),
    noBpm: all.filter((t) => !t.bpm).length,
    noKey: all.filter((t) => t.bpm && !t.key).length,
    settings: { range: cfg.range, limit: cfg.limit, disabled: cfg.disabled, autoUpdate: cfg.autoUpdate, sort: cfg.sort },
    decks: decks.map((d) => {
      const t = byPath.get(d.path);
      return { deck: d.deck, title: t ? t.title : path.basename(d.path), key: t && t.key, bpm: t && t.bpm, ref: d === ref, pinned: d.deck === pinned };
    }),
    history: history.map((p) => byPath.get(p)).filter(Boolean).map((t) => ({ path: t.path, title: t.title, key: t.key, bpm: t.bpm })),
  });
}

function refresh() {
  if (!currentPath) return;
  const t = byPath.get(currentPath);
  if (!t) return send('missing', { name: path.basename(currentPath) });
  send('now', suggest(t, lib, {
    range: cfg.range, limit: cfg.limit, disabled: new Set(cfg.disabled), ok: (p) => fs.existsSync(p), sort: cfg.sort, played: playedSet,
  }));
}

function setCurrent(p) {
  currentPath = p;
  if (history[history.length - 1] !== p) history = [...history, p].slice(-12);
  pushState();
  refresh();
}

// ---- Serato 4: tema cargado en cada deck ----
function applyDecks(list) {
  const sig = list.map((d) => d.deck + ':' + d.path).join('|');
  const changed = sig !== deckSig;
  deckSig = sig;
  decks = list;
  if (pinned && !list.some((d) => d.deck === pinned)) pinned = 0;
  const r = refDeck();
  if (changed && r) setCurrent(r.path); // el tema que acabas de cargar pasa a ser el actual
  else { pushState(); refresh(); }
}

async function pollS4() {
  if (polling || !s4.exists()) return;
  polling = true;
  try {
    const st = s4.stamp();
    if (st !== stamp4) {
      stamp4 = st;
      libStale = true;
      lastChange = Date.now();
      const r = await s4.loadDecks();
      playedSet = new Set(r.played);
      applyDecks(r.decks);
      s4Error = '';
    }
  } catch (e) {
    s4Error = String(e.message || e);
    pushState();
  } finally {
    polling = false;
  }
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
    pollS4();
    if (cfg.autoUpdate) setTimeout(() => checkUpdate(false), 4000);
  });
}

app.whenReady().then(() => {
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(cfgFile(), 'utf8')) }; } catch (_) {}
  // Con Serato 4 la biblioteca es la base master.sqlite; la carpeta _Serato_ queda desactualizada
  if (s4.exists()) {
    cfg.libs = cfg.libs.filter((l) => l.kind !== 'serato4' && l.path !== OLD_SERATO);
    cfg.libs.unshift({ ...S4 });
  } else if (!cfg.init && fs.existsSync(OLD_SERATO)) {
    cfg.libs.push({ path: OLD_SERATO, kind: 'serato', name: 'Serato (esta Mac)', root: 'auto' });
  }
  cfg.init = true;
  saveCfg();
  dragIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 48 });
  createWindow();
  setInterval(() => {
    detectApps();
    pollS4();
    // la biblioteca se relee cuando Serato lleva unos segundos sin escribir (no en medio de una mezcla)
    if (libStale && !building && Date.now() - lastChange > 8000) { libStale = false; rebuild(['serato4']); }
    if (++tick % 8 === 0 && !building) {
      const s = fileStamps();
      if (s !== stamps && s === lastSeen) rebuild(cfg.libs.filter((l) => l.kind === 'serato' || l.kind === 'rbxml').map((l) => l.path));
      lastSeen = s;
    }
    if (tick % 14400 === 0 && cfg.autoUpdate) checkUpdate(false);
  }, 1500);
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
      ? { path: sd, kind: 'serato', name: path.basename(path.dirname(sd)) || path.basename(sd), root: 'auto' }
      : { path: f, kind: 'folder', name: path.basename(f), root: 'auto' };
    if (!cfg.libs.some((l) => l.path === entry.path)) cfg.libs.push(entry);
  }
  saveCfg();
  await rebuild();
});
ipcMain.on('remove-lib', async (_e, p) => {
  if (p === S4.path) return;
  cfg.libs = cfg.libs.filter((l) => l.path !== p);
  loaded.delete(p);
  saveCfg();
  await rebuild();
});
ipcMain.on('setting', (_e, k, v) => {
  if (!['range', 'limit', 'disabled', 'autoUpdate', 'sort'].includes(k)) return;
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
ipcMain.handle('rb-find', () => rb.findXml());
ipcMain.handle('rb-choose', async () => {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'], filters: [{ name: 'XML de Rekordbox', extensions: ['xml'] }],
    defaultPath: path.join(os.homedir(), 'Documents'), message: 'Elige el XML exportado desde Rekordbox',
  });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('rb-use', async (_e, p) => {
  if (!rb.isRbXml(p)) return { error: 'Ese archivo no parece una exportación de Rekordbox.' };
  cfg.libs = cfg.libs.filter((l) => l.kind !== 'rbxml');
  loaded.delete(p);
  cfg.libs.push({ path: p, kind: 'rbxml', name: 'Rekordbox (XML)', root: 'auto' });
  saveCfg();
  await rebuild([p]);
  return { ok: true };
});
ipcMain.on('set-current', (_e, p) => setCurrent(p));
ipcMain.on('pin-deck', (_e, n) => {
  pinned = pinned === n ? 0 : n;
  const r = refDeck();
  if (r) setCurrent(r.path); else pushState();
});
ipcMain.on('drag', (e, p) => {
  try { e.sender.startDrag({ file: p, icon: dragIcon }); } catch (_) { return; }
  setTimeout(() => setCurrent(p), 250); // el tema arrastrado pasa a ser el actual
});
ipcMain.on('history-clear', () => { history = []; pushState(); });
ipcMain.on('check-update', () => checkUpdate(true));
ipcMain.on('install-update', installUpdate);
app.on('window-all-closed', () => app.quit());
