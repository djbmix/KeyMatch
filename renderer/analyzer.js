// Ventana oculta: decodifica el audio con Chromium y detecta la tonalidad.
const { ipcRenderer } = require('electron');
const fs = require('fs');
const { keyOf } = require('../lib/keydetect');

const SR = 11025;

async function analyze(file) {
  const data = await fs.promises.readFile(file);
  const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  const buf = await new OfflineAudioContext(1, 1, SR).decodeAudioData(ab);
  const ch = buf.numberOfChannels, n = buf.length, mono = new Float32Array(n);
  for (let c = 0; c < ch; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += d[i] / ch;
  }
  return keyOf(mono, SR);
}

ipcRenderer.on('job', async (_e, { path }) => {
  let key = null;
  try {
    key = await Promise.race([analyze(path), new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo')), 45000))]);
  } catch (_) {}
  ipcRenderer.send('job-result', { path, key });
});
