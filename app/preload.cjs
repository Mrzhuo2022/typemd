const { contextBridge, ipcRenderer, webUtils } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  invoke: (name, data) => ipcRenderer.invoke('command', name, data),
  listen: (callback) =>
    ipcRenderer.on('action', (_, name, data) => callback(name, data)),
  path: (file) => webUtils.getPathForFile(file),
})
