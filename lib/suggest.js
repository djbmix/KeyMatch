const { compat, bpmFit } = require('./camelot');

const MAX_PER_GENRE = 3; // evita que "otros géneros" se llene de un solo género

const name = (p) => (p[1] ? p[0] + ' › ' + p[1] : p[0]);
const lite = (t, label) => ({ path: t.path, title: t.title, artist: t.artist, key: t.key, bpm: t.bpm, label });

// Géneros de un tema = sus crates (primer nivel) y subgéneros = subcrates.
// Si no está en ningún crate, se usa el género de sus tags.
function groups(t, disabled) {
  const raw = t.crates.length ? t.crates : t.tgen ? [[t.tgen]] : [];
  return raw.filter((p) => !disabled.has(p[0]));
}

function suggest(cur, lib, { range = 0.10, disabled = new Set(), limit = 10, ok = () => true } = {}) {
  const cg = groups(cur, disabled);
  const current = lite(cur, cg.length ? name(cg[0]) : 'Sin género');
  if (!cur.key || !cur.bpm) return { current, same: [], other: [], missing: true };

  const cGen = new Set(cg.map((p) => p[0]));
  const cSub = new Set(cg.filter((p) => p[1]).map(name));
  const same = [], other = [];

  for (const t of lib) {
    if (t.path === cur.path) continue;
    const k = compat(cur.key, t.key);
    const b = bpmFit(cur.bpm, t.bpm, range);
    if (k < 0 || b < 0) continue;
    const g = groups(t, disabled);
    const shared = g.filter((p) => cGen.has(p[0]));
    if (shared.length) {
      const sub = shared.find((p) => p[1] && cSub.has(name(p)));
      same.push({ t: lite(t, name(sub || shared[0])), score: k * 10 + b * 5 + (sub ? 3 : 0) });
    } else {
      const first = g[0];
      other.push({ t: lite(t, first ? name(first) : 'Sin género'), g: first ? first[0] : '', score: k * 10 + b * 5 });
    }
  }

  const sort = (a) => a.sort((x, y) => y.score - x.score);
  const count = {};
  const diverse = sort(other).filter((x) => (count[x.g] = (count[x.g] || 0) + 1) <= Math.max(MAX_PER_GENRE, Math.ceil(limit / 3)));
  // comprueba que el archivo exista solo hasta completar la lista (rápido aunque el disco sea lento)
  const take = (arr) => {
    const out = [];
    for (const x of arr) {
      if (out.length >= limit) break;
      if (ok(x.t.path)) out.push(x.t);
    }
    return out;
  };
  return { current, same: take(sort(same)), other: take(diverse), missing: false };
}

module.exports = { suggest };
