const fs = require('fs');
const os = require('os');
const path = require('path');
const { toCamelot } = require('./camelot');

// Formato de Serato: bloques [etiqueta 4 bytes][largo uint32][datos], anidados.
const u16 = (b) => Buffer.from(b).swap16().toString('utf16le').replace(/\0/g, '');

function chunks(buf) {
  const out = [];
  let i = 0;
  while (i + 8 <= buf.length) {
    const len = buf.readUInt32BE(i + 4);
    out.push([buf.toString('ascii', i, i + 4), buf.subarray(i + 8, i + 8 + len)]);
    i += 8 + len;
  }
  return out;
}

// Carpetas _Serato_: la de ~/Music, las de discos externos y las elegidas a mano.
// "vol" es la raíz a la que Serato refiere las rutas guardadas.
function findDirs(extra = []) {
  const out = [];
  const add = (dir, vol) => {
    if (fs.existsSync(dir) && !out.some((o) => o.dir === dir)) out.push({ dir, vol });
  };
  add(path.join(os.homedir(), 'Music', '_Serato_'), '/');
  try {
    for (const v of fs.readdirSync('/Volumes')) add(path.join('/Volumes', v, '_Serato_'), path.join('/Volumes', v));
  } catch (_) {}
  for (const d of extra) {
    const m = d.match(/^\/Volumes\/[^/]+/);
    add(d, m ? m[0] : '/');
  }
  return out;
}

function readDatabase({ dir, vol }) {
  let buf;
  try { buf = fs.readFileSync(path.join(dir, 'database V2')); } catch (_) { return []; }
  const out = [];
  for (const [tag, data] of chunks(buf)) {
    if (tag !== 'otrk') continue;
    const f = {};
    for (const [t, v] of chunks(data)) f[t] = v;
    if (!f.pfil) continue;
    const txt = (k) => (f[k] ? u16(f[k]) : '');
    const p = path.join(vol, txt('pfil'));
    out.push({
      path: p,
      title: txt('tsng') || path.basename(p, path.extname(p)),
      artist: txt('tart'),
      tgen: txt('tgen'),
      bpm: Math.round(parseFloat(txt('tbpm'))) || null,
      key: toCamelot(txt('tkey')),
    });
  }
  return out;
}

// Cada crate es un archivo "Cumbia%%Cumbia Mx.crate" (los %% separan crate y subcrate).
function readCrates({ dir, vol }) {
  const out = [];
  const cdir = path.join(dir, 'Subcrates');
  let files = [];
  try { files = fs.readdirSync(cdir).filter((f) => f.endsWith('.crate')); } catch (_) {}
  for (const f of files) {
    let name = f.slice(0, -6);
    try { name = decodeURIComponent(name); } catch (_) {}
    const paths = [];
    try {
      for (const [tag, data] of chunks(fs.readFileSync(path.join(cdir, f)))) {
        if (tag !== 'otrk') continue;
        for (const [t, v] of chunks(data)) if (t === 'ptrk') paths.push(path.join(vol, u16(v)));
      }
    } catch (_) {}
    out.push({ parts: name.split('%%'), paths });
  }
  return out;
}

function load(extra) {
  const dirs = findDirs(extra);
  const tracks = [], crates = [];
  for (const d of dirs) {
    tracks.push(...readDatabase(d));
    crates.push(...readCrates(d));
  }
  return { dirs, tracks, crates };
}

// Cambia cuando Serato modifica la biblioteca o los crates
function stamp(dirs) {
  const parts = [];
  const st = (f) => { try { parts.push(fs.statSync(f).mtimeMs); } catch (_) {} };
  for (const d of dirs) {
    st(path.join(d.dir, 'database V2'));
    try {
      for (const f of fs.readdirSync(path.join(d.dir, 'Subcrates'))) st(path.join(d.dir, 'Subcrates', f));
    } catch (_) {}
  }
  return dirs.map((d) => d.dir).join('|') + parts.join(',');
}

// Campo 2 de cada entrada del historial = ruta completa del tema
function sessionPaths(buf, vol) {
  const paths = [];
  for (const [tag, data] of chunks(buf)) {
    if (tag !== 'oent') continue;
    for (const [t2, adat] of chunks(data)) {
      if (t2 !== 'adat') continue;
      let i = 0;
      while (i + 8 <= adat.length) {
        const id = adat.readUInt32BE(i);
        const len = adat.readUInt32BE(i + 4);
        if (id === 2) paths.push(path.join(vol, u16(adat.subarray(i + 8, i + 8 + len))));
        i += 8 + len;
      }
    }
  }
  return paths;
}

// Último tema registrado en la sesión más reciente de todas las bibliotecas
function latest(dirs) {
  let best = null;
  for (const { dir, vol } of dirs) {
    const sdir = path.join(dir, 'History', 'Sessions');
    let files = [];
    try { files = fs.readdirSync(sdir).filter((f) => f.endsWith('.session')); } catch (_) { continue; }
    for (const f of files) {
      try {
        const m = fs.statSync(path.join(sdir, f)).mtimeMs;
        if (!best || m > best.m) best = { m, file: path.join(sdir, f), vol };
      } catch (_) {}
    }
  }
  if (!best) return null;
  try {
    const ps = sessionPaths(fs.readFileSync(best.file), best.vol);
    return ps.length ? { path: ps[ps.length - 1] } : null;
  } catch (_) {
    return null;
  }
}

module.exports = { findDirs, load, stamp, latest };
