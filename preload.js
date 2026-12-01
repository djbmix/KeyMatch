const { contextBridge, ipcRenderer, webUtils } = require('electron');
const on = (ch) => (fn) => ipcRenderer.on(ch, (_e, d) => fn(d));

contextBridge.exposeInMainWorld('api', {
  pickSerato: () => ipcRenderer.invoke('pick-serato'),
  setCurrent: (p) => ipcRenderer.send('set-current', p),
  search: (q) => ipcRenderer.invoke('search', q),
  setRoot: (r) => ipcRenderer.send('set-root', r),
  setRange: (r) => ipcRenderer.send('set-range', r),
  setGenres: (off) => ipcRenderer.send('set-genres', off),
  pin: (b) => ipcRenderer.send('pin', b),
  drag: (p) => ipcRenderer.send('drag', p),
  pathForFile: (f) => webUtils.getPathForFile(f),
  onLibrary: on('library'),
  onNow: on('now'),
  onMissing: on('missing'),
  onStatus: on('status'),
});
