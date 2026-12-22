const { contextBridge, ipcRenderer } = require('electron')

function on(channel, listener) {
  const wrap = (evt, message) => listener(message)
  ipcRenderer.on(channel, wrap)
  return () => ipcRenderer.removeListener(channel, wrap)
}

contextBridge.exposeInMainWorld('ink', {
  onSetup: (listener) => on('ink:setup', listener),
  onPaint: (listener) => on('ink:paint', listener),
  onTool: (listener) => on('ink:tool', listener),
  onSafe: (listener) => on('ink:safe', listener),
  drawn: (ink) => ipcRenderer.send('ink:drawn', ink),
  tool: (state) => ipcRenderer.send('ink:tool', state)
})
