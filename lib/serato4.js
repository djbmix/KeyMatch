const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { toCamelot, titleBpm } = require('./camelot');

// Serato DJ Pro 4 guarda su biblioteca y su historial en una base SQLite.
// Se trabaja siempre sobre una COPIA de la base: nunca se toca la original.
const DB = path.join(os.homedir(), 'Library', 'Application Support', 'Serato', 'Library', 'master.sqlite');
const SNAP = path.join(os.tmpdir(), 'keymatch-snap');
const SQLITE = process.env.KEYMATCH_SQLITE || (fs.existsSync('/usr/bin/sqlite3') ? '/usr/bin/sqlite3' : 'sqlite3');

const exists = () => fs.existsSync(DB);

// Cambia cada vez que Serato escribe (cargar un tema, analizar, editar crates)
const stamp = () => ['', '-wal'].map((e) => { try { return fs.statSync(DB + e).mtimeMs; } catch (_) { return 0; } }).join(',');

function sql(db, q) {
  return new Promise((res, rej) =>
    execFile(SQLITE, ['-cmd', '.timeout 8000', '-json', db, q], { maxBuffer: 1 << 29 }, (e, out) => {
      if (e) return rej(e);
      const t = out.trim();
      try { res(t ? JSON.parse(t) : []); } catch (x) { rej(x); }
    }));
}

// Una sola lectura a la vez: así nunca se pisan dos copias ni dos consultas
let chain = Promise.resolve();
function exclusive(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

// Copia la base (y su -wal) a una carpeta temporal propia de esta lectura, la deja como
// un solo archivo y la borra al terminar. La base original de Serato nunca se toca.
function withSnapshot(fn) {
  return exclusive(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keymatch-snap-'));
    try {
      for (let i = 0; i < 3; i++) {
        const before = stamp();
        for (const e of ['', '-wal']) {
          fs.rmSync(path.join(dir, 'master.sqlite' + e), { force: true });
          if (fs.existsSync(DB + e)) fs.copyFileSync(DB + e, path.join(dir, 'master.sqlite' + e));
        }
        if (stamp() === before) break; // nada cambió mientras se copiaba
      }
      const db = path.join(dir, 'master.sqlite');
      await sql(db, 'PRAGMA journal_mode=DELETE;'); // incorpora el -wal a la copia
      return await fn(db);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

const abs = (base, p) => path.join(base || '/', p);

// Biblioteca completa: temas (BPM, tonalidad) y crates con su jerarquía
function loadLibrary() {
  return withSnapshot(readLibrary);
}

async function readLibrary(db) {
  const COLS = 'id, portable_id AS p, file_name AS f, name AS n, artist AS ar, genre AS g, bpm, key, location_id AS loc';
  const WHERE = " FROM asset WHERE portable_id IS NOT NULL AND portable_id <> ''";
  let rows;
  try { rows = await sql(db, 'SELECT ' + COLS + ', dj_play_count AS pc' + WHERE); }
  catch (_) { rows = await sql(db, 'SELECT ' + COLS + WHERE); } // versión de Serato sin contador de reproducciones
  const locs = await sql(db, 'SELECT id, path FROM location');
  const cont = await sql(db, 'SELECT id, parent_id AS pid, name, type FROM container');
  const mem = await sql(db, 'SELECT ca.asset_id AS aid, lc.container_id AS cid FROM container_asset ca JOIN location_container lc ON lc.id = ca.location_container_id');
  const base = new Map(locs.map((l) => [l.id, l.path]));
  const byId = new Map();
  const tracks = rows.map((r) => {
    const p = abs(base.get(r.loc), r.p);
    const t = {
      path: p,
      title: r.n || path.basename(p, path.extname(p)),
      artist: r.ar || '',
      tgen: r.g || '',
      // el BPM va al inicio del título; si no, el que analizó Serato
      bpm: titleBpm(r.f || path.basename(p)) || titleBpm(r.n) || Math.round(Number(r.bpm)) || null,
      key: toCamelot(r.key),
      plays: Number(r.pc) || 0,
      last: 0,
      dirs: path.dirname(r.p).split('/').filter(Boolean),
    };
    byId.set(r.id, t);
    return t;
  });

  // última vez que cargaste cada tema (para "hace tiempo sin tocar")
  try {
    for (const x of await sql(db, 'SELECT asset_id AS aid, MAX(start_time) AS last FROM history_entry WHERE asset_id IS NOT NULL GROUP BY asset_id')) {
      const t = byId.get(x.aid);
      if (t) t.last = Number(x.last) || 0;
    }
  } catch (_) {}

  const c = new Map(cont.map((x) => [x.id, x]));
  const rootId = (cont.find((x) => x.name === 'Serato Library root') || {}).id;
  const partsOf = (id) => {
    const out = [];
    let cur = c.get(id), guard = 0;
    while (cur && cur.id !== rootId && guard++ < 20) { out.unshift(cur.name); cur = c.get(cur.pid); }
    return cur && cur.id === rootId ? out : null;
  };
  const members = new Map();
  for (const m of mem) {
    const t = byId.get(m.aid);
    if (!t) continue;
    if (!members.has(m.cid)) members.set(m.cid, []);
    members.get(m.cid).push(t.path);
  }
  const crates = [];
  for (const x of cont) {
    if (x.type !== 1) continue;
    const parts = partsOf(x.id);
    if (parts && parts.length) crates.push({ parts, paths: members.get(x.id) || [] });
  }
  return { tracks, crates };
}

// Temas cargados ahora en los decks (end_time = -1), el más reciente de cada deck
function loadDecks() {
  return withSnapshot(readDecks);
}

async function readDecks(db) {
  const rows = await sql(db,
    'SELECT h.deck AS deck, h.portable_id AS p, h.start_time AS st, l.path AS lp FROM history_entry h ' +
    'LEFT JOIN location l ON l.id = h.location_id ' +
    'WHERE h.end_time = -1 AND h.session_id = (SELECT max(session_id) FROM history_entry) ORDER BY h.start_time');
  const byDeck = new Map();
  for (const r of rows) byDeck.set(r.deck, { deck: r.deck, path: abs(r.lp, r.p), st: r.st });

  // temas que ya sonaron en las últimas 8 horas ("esta noche")
  let played = [];
  try {
    played = (await sql(db,
      'SELECT h.portable_id AS p, l.path AS lp FROM history_entry h LEFT JOIN location l ON l.id = h.location_id ' +
      "WHERE (h.played = 1 OR h.end_time <> -1) AND h.start_time > CAST(strftime('%s','now') AS INTEGER) - 28800"))
      .map((r) => abs(r.lp, r.p));
  } catch (_) {}
  return { decks: [...byDeck.values()], played };
}

module.exports = { exists, stamp, loadLibrary, loadDecks };
