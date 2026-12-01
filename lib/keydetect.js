const { fromPc } = require('./camelot');

// Detección de tonalidad: croma (energía por nota) + perfiles de Krumhansl-Kessler.
const N = 4096, HOP = 2048;
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const HANN = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

function corr(x, y) {
  const mx = x.reduce((a, b) => a + b) / 12, my = y.reduce((a, b) => a + b) / 12;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < 12; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  return sxy / (Math.sqrt(sxx * syy) || 1);
}

// samples: audio mono; sr: frecuencia de muestreo. Devuelve Camelot ("8A") o null.
function keyOf(samples, sr, seconds = 60) {
  const segLen = Math.min(samples.length, Math.floor(seconds * sr));
  if (segLen < 5 * sr) return null;
  const start = Math.floor((samples.length - segLen) / 2);
  const lo = Math.ceil((80 * N) / sr), hi = Math.floor((2000 * N) / sr);
  const pcOf = new Int8Array(hi + 1).fill(-1);
  for (let k = lo; k <= hi; k++) {
    const midi = 69 + 12 * Math.log2(((k * sr) / N) / 440);
    const r = Math.round(midi);
    if (Math.abs(midi - r) < 0.3) pcOf[k] = ((r % 12) + 12) % 12;
  }
  const chroma = new Float64Array(12);
  const re = new Float32Array(N), im = new Float32Array(N);
  for (let pos = start; pos + N <= start + segLen; pos += HOP) {
    for (let i = 0; i < N; i++) { re[i] = samples[pos + i] * HANN[i]; im[i] = 0; }
    fft(re, im);
    for (let k = lo; k <= hi; k++) if (pcOf[k] >= 0) chroma[pcOf[k]] += Math.sqrt(Math.hypot(re[k], im[k]));
  }
  if (!chroma.some((v) => v > 0)) return null;
  let best = -2, bestKey = null;
  for (let t = 0; t < 12; t++) {
    const rot = Array.from({ length: 12 }, (_, i) => chroma[(t + i) % 12]);
    const cM = corr(rot, MAJ), cm = corr(rot, MIN);
    if (cM > best) { best = cM; bestKey = fromPc(t, false); }
    if (cm > best) { best = cm; bestKey = fromPc(t, true); }
  }
  return bestKey;
}

module.exports = { keyOf };
