const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('state:get'),
  saveReminder: (r) => ipcRenderer.invoke('reminder:save', r),
  deleteReminder: (id) => ipcRenderer.invoke('reminder:delete', id),
  toggleReminder: (id, on) => ipcRenderer.invoke('reminder:toggle', { id, on }),
  testReminder: (r) => ipcRenderer.invoke('reminder:test', r),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  setTimers: (list) => ipcRenderer.invoke('timer:set', list),
  pauseAlerts: (min) => ipcRenderer.invoke('app:pause', min),
  snoozeAll: (min) => ipcRenderer.invoke('app:snoozeAll', min),
  dismissAll: () => ipcRenderer.invoke('app:dismissAll'),
  pickFile: (kind) => ipcRenderer.invoke('dialog:pickFile', kind),
  exportData: () => ipcRenderer.invoke('data:export'),
  importData: () => ipcRenderer.invoke('data:import'),
  openDataFolder: () => ipcRenderer.invoke('data:folder'),
  win: (action) => ipcRenderer.invoke('win:action', action),
  previewSound: (s) => ipcRenderer.invoke('preview:sound', s),
  previewTts: (t) => ipcRenderer.invoke('preview:tts', t),
  stopSound: () => ipcRenderer.invoke('worker:stop'),

  onStateChanged: (cb) => ipcRenderer.on('state:changed', () => cb()),
  onNav: (cb) => ipcRenderer.on('nav', (e, view) => cb(view)),
  onAlertFired: (cb) => ipcRenderer.on('alert:fired', (e, p) => cb(p)),

  alert: {
    payload: () => ipcRenderer.invoke('alert:payload'),
    action: (alertId, action, value) => ipcRenderer.invoke('alert:action', { alertId, action, value }),
  },
  onWorkerPlay: (cb) => ipcRenderer.on('worker:play', (e, msg) => cb(msg)),
});
