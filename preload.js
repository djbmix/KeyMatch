const { contextBridge, ipcRenderer } = require('electron');
const on = (ch) => (fn) => ipcRenderer.on(ch, (_e, d) => fn(d));
const send = (ch) => (...a) => ipcRenderer.send(ch, ...a);

contextBridge.exposeInMainWorld('api', {
  addLibs: () => ipcRenderer.invoke('add-libs'),
  search: (q) => ipcRenderer.invoke('search', q),
  removeLib: send('remove-lib'),
  setting: send('setting'),
  rbFind: () => ipcRenderer.invoke('rb-find'),
  rbChoose: () => ipcRenderer.invoke('rb-choose'),
  rbUse: (p) => ipcRenderer.invoke('rb-use', p),
  setCurrent: send('set-current'),
  pinDeck: send('pin-deck'),
  drag: send('drag'),
  historyClear: send('history-clear'),
  checkUpdate: send('check-update'),
  installUpdate: send('install-update'),
  onState: on('state'),
  onNow: on('now'),
  onMissing: on('missing'),
  onProgress: on('progress'),
  onUpdate: on('update'),
});
