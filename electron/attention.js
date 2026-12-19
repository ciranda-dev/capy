// A call rings in a window nobody is looking at: the page tells main when the ring starts and stops
// ('app:ringing'), and while the window isn't focused main asks the system for attention (the Dock icon bounces on
// macOS, the taskbar button flashes elsewhere) until the ring ends, on every path: 30 s, Decline, Join, the call
// emptying, answered on another device.
//
// Never under Do not disturb or Busy (the card only), for a muted room or for a call on another device of yours. A
// secure room's ring may: a bounce names nobody. Needs nothing of Electron but in init(), so Node and Bare test it
// with fakes (Bare has no process global: the platform comes from which-runtime)
const { platform: PLATFORM } = require('which-runtime')

function create({ getWindow, platform = PLATFORM, dock = null, dnd = () => false }) {
  let ringing = false
  let bounce = null // the Dock's request, while it bounces
  let flashed = null // the window whose taskbar button flashes

  function setRinging(on) {
    const next = on === true
    if (next === ringing) return
    ringing = next
    if (ringing) ask()
    else calm()
  }

  function ask() {
    const win = getWindow()
    const usable = !!win && !win.isDestroyed()
    if (dnd() || (usable && win.isFocused())) return // in front, the card is the ring
    if (platform === 'darwin') {
      if (dock) bounce = dock.bounce('critical')
    } else if (usable) {
      win.flashFrame(true)
      flashed = win
    }
  }

  function calm() {
    if (bounce !== null) dock.cancelBounce(bounce)
    bounce = null
    if (flashed && !flashed.isDestroyed()) flashed.flashFrame(false)
    flashed = null
  }

  return { setRinging, isRinging: () => ringing }
}

// The listener on the window's word: only Capy's own window is heard (electron/guard.js)
function init({
  getWindow,
  dnd,
  ipc = require('electron').ipcMain,
  app = require('electron').app,
  fromApp = require('./guard').fromApp
}) {
  const attention = create({ getWindow, dock: app.dock || null, dnd })
  ipc.on('app:ringing', (evt, on) => {
    if (fromApp(evt)) attention.setRinging(on === true)
  })
  return attention
}

module.exports = { create, init }
