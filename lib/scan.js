const fs = require('fs');
const path = require('path');
const { toCamelot, titleBpm } = require('./camelot');

// Respaldo para carpetas de música sin biblioteca de Serato:
// lee BPM y tonalidad de los tags y usa las carpetas como géneros.
const EXT = new Set(['.mp3', '.m4a', '.flac', '.wav', '.aif', '.aiff']);

function walk(dir, out = []) {
  let items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
  for (const it of items) {
    if (it.name.startsWith('.') || it.name === '_Serato_') continue;
    const p = path.join(dir, it.name);
    if (it.isDirectory()) walk(p, out);
    else if (EXT.has(path.extname(it.name).toLowerCase())) out.push(p);
  }
  return out;
}

async function readTags(file) {
  const mm = await import('music-metadata');
  let c = {};
  try { c = (await mm.parseFile(file, { skipCovers: true, duration: false })).common; } catch (_) {}
  return {
    path: file,
    title: c.title || path.basename(file, path.extname(file)),
    artist: c.artist || '',
    tgen: (c.genre && c.genre[0]) || '',
    bpm: titleBpm(c.title) || titleBpm(path.basename(file)) || (c.bpm ? Math.round(c.bpm) : null),
    key: toCamelot(c.key),
  };
}

async function scanFolder(root, cacheFile, onProgress) {
  let cache = {};
  try {
    const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (raw.root === root) cache = raw.files;
  } catch (_) {}
  const files = walk(root);
  const next = {}, tracks = [], groups = {};
  let i = 0, done = 0;

  async function worker() {
    while (i < files.length) {
      const f = files[i++];
      let st;
      try { st = fs.statSync(f); } catch (_) { continue; }
      const hit = cache[f];
      const t = hit && hit.m === st.mtimeMs && hit.s === st.size ? hit.t : await readTags(f);
      next[f] = { m: st.mtimeMs, s: st.size, t };
      tracks.push(t);
      const parts = path.relative(root, path.dirname(f)).split(path.sep).filter(Boolean).slice(0, 3);
      if (parts.length) (groups[parts.join('%%')] = groups[parts.join('%%')] || { parts, paths: [] }).paths.push(f);
      if (++done % 25 === 0) onProgress({ done, total: files.length });
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  try { fs.writeFileSync(cacheFile, JSON.stringify({ root, files: next })); } catch (_) {}
  return { tracks, crates: Object.values(groups) };
}

module.exports = { scanFolder };
