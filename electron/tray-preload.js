const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('tray', {
  getState: () => ipcRenderer.invoke('tray:state'),
  onState: (listener) => {
    const wrap = (evt, state) => listener(state)
    ipcRenderer.on('tray:state', wrap)
    return () => ipcRenderer.removeListener('tray:state', wrap)
  },
  command: (command) => ipcRenderer.send('tray:command', command),
  resize: (height) => ipcRenderer.send('tray:resize', height)
})
