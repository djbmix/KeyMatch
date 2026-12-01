const { contextBridge, ipcRenderer } = require('electron');
const on = (ch) => (fn) => ipcRenderer.on(ch, (_e, d) => fn(d));
const send = (ch) => (...a) => ipcRenderer.send(ch, ...a);

contextBridge.exposeInMainWorld('api', {
  addLibs: () => ipcRenderer.invoke('add-libs'),
  search: (q) => ipcRenderer.invoke('search', q),
  removeLib: send('remove-lib'),
  rescan: send('rescan'),
  libRoot: send('lib-root'),
  setting: send('setting'),
  setCurrent: send('set-current'),
  drag: send('drag'),
  historyClear: send('history-clear'),
  checkUpdate: send('check-update'),
  installUpdate: send('install-update'),
  onState: on('state'),
  onNow: on('now'),
  onMissing: on('missing'),
  onProgress: on('progress'),
  onUpdate: on('update'),
  onAnalysis: on('analysis'),
});
