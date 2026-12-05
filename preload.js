const { contextBridge, ipcRenderer: i } = require('electron');
contextBridge.exposeInMainWorld('api', {
  get: k => i.invoke('get', k),
  set: (k, v) => i.invoke('set', k, v),
  ai: (p, o) => i.invoke('ai', p, o),
  stt: b => i.invoke('stt', b),
  tts: (t, v) => i.invoke('tts', t, v),
  upd: { check: () => i.invoke('upd:check'), install: o => i.invoke('upd:install', o) }
});
