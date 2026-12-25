// The only door between the page and the application: a few named requests, nothing else.
const { contextBridge, ipcRenderer } = require('electron');
const NEWS = ['screen', 'update', 'progress', 'state'];
contextBridge.exposeInMainWorld('corniche', {
  info: () => ipcRenderer.invoke('info'),
  set: (key, value) => ipcRenderer.invoke('set', String(key), value),
  run: (what) => ipcRenderer.invoke('run', String(what)),
  on: (what, f) => { if (NEWS.includes(what)) ipcRenderer.on(what, (_, data) => f(data)); },
});
