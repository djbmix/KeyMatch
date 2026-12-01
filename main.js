const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { suggest } = require('./lib/suggest');
const serato = require('./lib/serato');

let win, dragIcon;
let dirs = [], byPath = new Map(), lib = [], stamp = '';
let currentPath = null, lastPath = null, ready = false, tick = 0;
let cfg = { range: 0.10, disabled: [], extra: [] };

const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
const saveCfg = () => { try { fs.writeFileSync(cfgFile(), JSON.stringify(cfg)); } catch (_) {} };
const send = (ch, d) => win && !win.isDestroyed() && win.webContents.send(ch, d);

function reload() {
  const data = serato.load(cfg.extra);
  dirs = data.dirs;
  byPath = new Map(data.tracks.map((t) => [t.path, { ...t, crates: [] }]));
  for (const c of data.crates) {
    for (const p of c.paths) {
      const t = byPath.get(p);
      if (t) t.crates.push(c.parts);
    }
  }
  lib = [...byPath.values()].filter((t) => t.key && t.bpm);
  stamp = serato.stamp(dirs);
  ready = true;
  const genres = [...new Set(data.crates.map((c) => c.parts[0]))].sort((a, b) => a.localeCompare(b));
  send('library', {
    found: dirs.length > 0, dirs: dirs.map((d) => d.dir), count: byPath.size,
    noData: byPath.size - lib.length, genres, disabled: cfg.disabled, range: cfg.range,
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
