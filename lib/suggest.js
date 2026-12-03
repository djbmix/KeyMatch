const { compat, bpmFit } = require('./camelot');

const MAX_PER_GENRE = 3; // evita que "otros géneros" se llene de un solo género

const sameName = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const label = (t) => (t.genre ? (t.sub ? t.genre + ' › ' + t.sub : t.genre) : 'Sin género');
const lite = (t, played) => ({ path: t.path, title: t.title, artist: t.artist, key: t.key, bpm: t.bpm, label: label(t), played: !!played });

// "Mismo género" = el género principal del tema es el mismo que el del tema que suena.
// sort: 'best' = mejor compatibilidad, 'fav' = los que más tocas, 'fresh' = hace más tiempo sin tocar.
// Los temas que ya sonaron esta noche (played) van siempre al final y se muestran atenuados.
function suggest(cur, lib, { range = 0.10, limit = 10, ok = () => true, sort = 'best', played = new Set() } = {}) {
  const current = lite(cur, false);
  if (!cur.key || !cur.bpm) return { current, same: [], other: [], missing: true };

  const same = [], other = [];
  for (const t of lib) {
    if (t.path === cur.path) continue;
    const k = compat(cur.key, t.key);
    const b = bpmFit(cur.bpm, t.bpm, range);
    if (k < 0 || b < 0) continue;
    const pl = played.has(t.path);
    const sg = sameName(cur.genre, t.genre);
    const sub = sg && sameName(cur.sub, t.sub);
    const e = { score: k * 10 + b * 5 + (sub ? 3 : 0), plays: t.plays || 0, last: t.last || 0, pl: pl ? 1 : 0, g: t.genre || '', t: lite(t, pl) };
    (sg ? same : other).push(e);
  }

  const cmp = (x, y) =>
    x.pl - y.pl ||
    (sort === 'fav' ? y.plays - x.plays : sort === 'fresh' ? x.last - y.last : 0) ||
    y.score - x.score;
  const sorted = (a) => a.sort(cmp);
  const count = {};
  const diverse = sorted(other).filter((x) => (count[x.g] = (count[x.g] || 0) + 1) <= Math.max(MAX_PER_GENRE, Math.ceil(limit / 3)));

  // comprueba que el archivo exista solo hasta completar la lista (rápido aunque el disco sea lento)
  const take = (arr) => {
    const out = [];
    for (const x of arr) {
      if (out.length >= limit) break;
      if (ok(x.t.path)) out.push(x.t);
    }
    return out;
  };
  return { current, same: take(sorted(same)), other: take(diverse), missing: false };
}

module.exports = { suggest };
