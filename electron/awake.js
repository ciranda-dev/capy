// a call with video or a shared screen keeps the display on: watching it touches no key
function init({
  ipc = require('electron').ipcMain,
  blocker = require('electron').powerSaveBlocker,
  fromApp = require('./guard').fromApp
} = {}) {
  let id = null
  const set = (on) => {
    if (on && id === null) id = blocker.start('prevent-display-sleep')
    else if (!on && id !== null) {
      blocker.stop(id)
      id = null
    }
  }
  ipc.on('call:awake', (evt, on) => {
    if (fromApp(evt)) set(on === true)
  })
  return {
    // a page that reloads, crashes or closes can no longer let it go
    watch(win) {
      const off = () => set(false)
      win.on('closed', off)
      win.webContents.on('did-start-loading', off)
      win.webContents.on('render-process-gone', off)
    }
  }
}

module.exports = { init }
