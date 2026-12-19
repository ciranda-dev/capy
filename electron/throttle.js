// Chromium throttles a page it takes to be in the background, so a call's shared screen falls
// behind in a window nobody sees. While a call is on, main turns that throttling off for the window
// (webContents.setBackgroundThrottling(false)), and on again when it ends. The call is what the
// window already tells main each time it changes ('app:auto-update-facts'), and electron/keep.js
// asks inCall() before it throttles a window it shows again.
//
// With throttling off, the page says it is visible however its window is (Electron's docs: the
// switch "also affects the Page Visibility API"), so main tells the window when it is minimized or
// hidden away and when it is back ('app:command' { type: 'window-sight', away }): the privacy
// screen that turns on in the background (renderer/js/privacy.js) and the call's diagnostics read
// it. A window covered by other windows, which only Chromium tells apart, isn't while a call is on.
// This file needs nothing of Electron but in init(), so Node tests it with a fake window.

function create({ getWindow }) {
  let call = false

  // A call began or ended in the window
  function setCall(on) {
    const next = on === true
    if (next === call) return
    call = next
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    if (call) win.webContents.setBackgroundThrottling(false)
    // a window hidden in the tray keeps what keep.js gave it, and throttles again when it shows
    else if (win.isVisible()) win.webContents.setBackgroundThrottling(true)
  }

  // Tells a window, each time, whether it is minimized or hidden away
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

// The listener on the window's facts: only Capy's own window is heard (electron/guard.js)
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
