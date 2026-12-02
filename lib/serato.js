const fs = require('fs');
const path = require('path');
const { toCamelot, titleBpm } = require('./camelot');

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

// Busca una carpeta _Serato_ dentro de la carpeta elegida (o la propia carpeta)
function findSeratoDir(folder, depth = 3) {
  if (path.basename(folder) === '_Serato_' || fs.existsSync(path.join(folder, 'database V2'))) return folder;
  const direct = path.join(folder, '_Serato_');
  if (fs.existsSync(direct)) return direct;
  if (depth <= 0) return null;
  let items = [];
  try { items = fs.readdirSync(folder, { withFileTypes: true }); } catch (_) { return null; }
  for (const it of items) {
    if (!it.isDirectory() || it.name.startsWith('.')) continue;
    const r = findSeratoDir(path.join(folder, it.name), depth - 1);
    if (r) return r;
  }
  return null;
}

// Serato guarda las rutas relativas al volumen donde vive _Serato_
const volumeOf = (dir) => (dir.match(/^\/Volumes\/[^/]+/) || ['/'])[0];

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
      bpm: titleBpm(txt('tsng')) || titleBpm(path.basename(p)) || Math.round(parseFloat(txt('tbpm'))) || null,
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

function loadSerato(dir) {
  const d = { dir, vol: volumeOf(dir) };
  return { tracks: readDatabase(d), crates: readCrates(d) };
}

// Cambia cuando Serato modifica la biblioteca o los crates
function stamp(dir) {
  const parts = [];
  const st = (f) => { try { parts.push(fs.statSync(f).mtimeMs); } catch (_) {} };
  st(path.join(dir, 'database V2'));
  try {
    for (const f of fs.readdirSync(path.join(dir, 'Subcrates'))) st(path.join(dir, 'Subcrates', f));
  } catch (_) {}
  return parts.join(',');
}

module.exports = { findSeratoDir, loadSerato, stamp };
