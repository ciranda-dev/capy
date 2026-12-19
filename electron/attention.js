const { platform: PLATFORM } = require('which-runtime')

function create({ getWindow, platform = PLATFORM, dock = null, dnd = () => false }) {
  let ringing = false
  let bounce = null
  let flashed = null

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
    if (dnd() || (usable && win.isFocused())) return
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
