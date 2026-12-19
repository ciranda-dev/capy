function create({ getWindow }) {
  let call = false

  function setCall(on) {
    const next = on === true
    if (next === call) return
    call = next
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    if (call) win.webContents.setBackgroundThrottling(false)
    else if (win.isVisible()) win.webContents.setBackgroundThrottling(true)
  }

  function watch(win) {
    const tell = () => {
      if (win.isDestroyed()) return
      const away = win.isMinimized() || !win.isVisible()
      win.webContents.send('app:command', { type: 'window-sight', away })
    }
    for (const name of ['minimize', 'restore', 'hide', 'show']) win.on(name, tell)
    win.webContents.on('did-finish-load', tell)
  }

  return { setCall, watch, inCall: () => call }
}

function init({
  getWindow,
  ipc = require('electron').ipcMain,
  fromApp = require('./guard').fromApp
}) {
  const throttle = create({ getWindow })
  ipc.on('app:auto-update-facts', (evt, facts) => {
    if (!fromApp(evt) || !facts || typeof facts !== 'object') return
    throttle.setCall(!!facts.call)
  })
  return throttle
}

module.exports = { create, init }
