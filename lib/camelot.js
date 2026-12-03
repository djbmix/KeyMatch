const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function majorNumber(pc) {
  return ((((pc * 7) % 12) + 7) % 12) + 1;
}

function toCamelot(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = s.match(/^(\d{1,2})\s*([ABab])$/);
  if (m) {
    const n = +m[1];
    return n >= 1 && n <= 12 ? n + m[2].toUpperCase() : null;
  }
  m = s.match(/^([A-Ga-g])([#b♯♭]?)\s*(.*)$/);
  if (!m) return null;
  let pc = PC[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') pc += 1;
  if (m[2] === 'b' || m[2] === '♭') pc -= 1;
  pc = (pc + 12) % 12;
  const minor = m[3] === 'm' || /^min/i.test(m[3]);
  return minor ? majorNumber((pc + 3) % 12) + 'A' : majorNumber(pc) + 'B';
}

// 3 = misma clave, 2 = vecina (±1) o relativa (A/B), -1 = no compatible
function compat(a, b) {
  if (!a || !b) return -1;
  const na = +a.slice(0, -1), nb = +b.slice(0, -1);
  const la = a.slice(-1), lb = b.slice(-1);
  if (na === nb && la === lb) return 3;
  if (na === nb) return 2;
  const d = Math.min(Math.abs(na - nb), 12 - Math.abs(na - nb));
  return la === lb && d === 1 ? 2 : -1;
}

// 1 = mismo BPM, 0 = en el límite del rango, -1 = fuera. Acepta doble y mitad.
function bpmFit(cur, cand, range = 0.10) {
  if (!cur || !cand) return -1;
  let best = -1;
  for (const r of [1, 2, 0.5]) {
    const diff = Math.abs(cand / (cur * r) - 1);
    if (diff <= range) best = Math.max(best, 1 - diff / range);
  }
  return best;
}

// Camelot a partir de la nota tónica (C=0 ... B=11) y modo
function fromPc(pc, minor) {
  return minor ? majorNumber((pc + 3) % 12) + 'A' : majorNumber(pc) + 'B';
}

// En tus títulos el BPM va al inicio: "123. MI REFE - ..." => 123
function titleBpm(s) {
  const m = String(s || '').match(/^\s*(\d{2,3})(?=[\s.\-_)]|$)/);
  const n = m ? +m[1] : 0;
  return n >= 60 && n <= 220 ? n : null;
}

module.exports = { toCamelot, compat, bpmFit, fromPc, titleBpm };
