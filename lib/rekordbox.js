const fs = require('fs');
const os = require('os');
const path = require('path');
const { toCamelot, titleBpm } = require('./camelot');

// Rekordbox: se lee la colección que tú exportas desde el propio programa
// (Archivo → Exportar colección en formato xml).
const MASTER = path.join(os.homedir(), 'Library', 'Pioneer', 'rekordbox', 'master.db');

function installed() {
  if (fs.existsSync(MASTER)) return true;
  try { return fs.readdirSync('/Applications').some((n) => /rekordbox/i.test(n)); } catch (_) { return false; }
}

const isRbXml = (file) => {
  try {
    const fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(2048);
    const n = fs.readSync(fd, b, 0, 2048, 0);
    fs.closeSync(fd);
    return b.toString('utf8', 0, n).includes('<DJ_PLAYLISTS');
  } catch (_) { return false; }
};

// Busca exportaciones de Rekordbox en las carpetas habituales (como la ruta que se propone sola)
function findXml() {
  const home = os.homedir();
  const roots = ['Documents', 'Downloads', 'Desktop', 'Music', path.join('Library', 'Pioneer', 'rekordbox')].map((d) => path.join(home, d));
  const out = [];
  const walk = (dir, depth) => {
    let items = [];
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const it of items) {
      if (it.name.startsWith('.')) continue;
      const p = path.join(dir, it.name);
      if (it.isDirectory()) { if (depth > 0) walk(p, depth - 1); }
      else if (/\.xml$/i.test(it.name) && isRbXml(p)) {
        const st = fs.statSync(p);
        out.push({ path: p, mtime: st.mtimeMs, size: st.size });
      }
    }
  };
  roots.forEach((r) => walk(r, 2));
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, 8);
}

const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
});

function attrs(s) {
  const a = {};
  for (const m of s.matchAll(/([\w:-]+)="([^"]*)"/g)) a[m[1]] = decode(m[2]);
  return a;
}

const toPath = (loc) => {
  const p = loc.replace(/^file:\/\/localhost/, '').replace(/^file:\/\//, '');
  try { return decodeURIComponent(p); } catch (_) { return p; }
};

const TAG = '((?:"[^"]*"|[^>"])*?)';

function loadXml(file) {
  const xml = fs.readFileSync(file, 'utf8');
  const cs = xml.indexOf('<COLLECTION');
  const ce = xml.indexOf('</COLLECTION>');
  const coll = cs >= 0 ? xml.slice(cs, ce >= 0 ? ce : undefined) : '';
  const byId = new Map(), tracks = [];

  for (const m of coll.matchAll(new RegExp('<TRACK\\s' + TAG + '\\/?>', 'g'))) {
    const a = attrs(m[1]);
    if (!a.Location) continue;
    const p = toPath(a.Location);
    const t = {
      path: p,
      title: a.Name || path.basename(p, path.extname(p)),
      artist: a.Artist || '',
      tgen: a.Genre || '',
      bpm: titleBpm(path.basename(p)) || titleBpm(a.Name) || Math.round(parseFloat(a.AverageBpm)) || null,
      key: toCamelot(a.Tonality),
      dirs: path.dirname(p).split('/').filter(Boolean),
      plays: Number(a.PlayCount) || 0,
    };
    tracks.push(t);
    if (a.TrackID) byId.set(a.TrackID, t);
  }

  // Las listas de reproducción de Rekordbox hacen de crates (carpetas = crates madre)
  const crates = [];
  const ps = xml.indexOf('<PLAYLISTS');
  if (ps >= 0) {
    const stack = [];
    const parts = (node) => [...stack.map((n) => n.name), node.name].filter((n, i) => !(i === 0 && n === 'ROOT'));
    const tok = new RegExp('<NODE\\s' + TAG + '(\\/?)>|<\\/NODE>|<TRACK\\s+Key="([^"]*)"\\s*\\/?>', 'g');
    for (const x of xml.slice(ps).matchAll(tok)) {
      const s = x[0];
      if (s.startsWith('</NODE')) {
        const node = stack.pop();
        if (node) { const p = parts(node); if (p.length) crates.push({ parts: p, paths: node.paths }); }
      } else if (s.startsWith('<NODE')) {
        const a = attrs(x[1]);
        const node = { name: a.Name || '', paths: [] };
        if (x[2] === '/') { const p = parts(node); if (p.length) crates.push({ parts: p, paths: [] }); }
        else stack.push(node);
      } else if (stack.length) {
        const t = byId.get(decode(x[3]));
        if (t) stack[stack.length - 1].paths.push(t.path);
      }
    }
  }
  return { tracks, crates };
}

module.exports = { installed, isRbXml, findXml, loadXml, stamp: (f) => { try { return fs.statSync(f).mtimeMs; } catch (_) { return 0; } } };
