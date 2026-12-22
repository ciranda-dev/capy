const ACCESSIBILITY =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
const SIDES = { ControlRight: 'CtrlRight', MetaRight: 'MetaRight' }

function keycodeOf(code, keys) {
  const name = /^F([1-9]|1\d|2[0-4])$/.test(code) ? code : SIDES[code]
  return name && Number.isInteger(keys[name]) ? keys[name] : null
}

function create({
  shortcuts,
  hook = null,
  keys = {},
  trusted = () => true,
  openAccess = () => {},
  send
}) {
  let mute = null
  let talk = null
  let held = false
  let asked = false

  const onMute = () => send({ action: 'mute' })
  const onDown = (event) => {
    if (event.keycode !== talk || held) return
    held = true
    send({ action: 'talk', down: true })
  }
  const onUp = (event) => {
    if (event.keycode !== talk || !held) return
    held = false
    send({ action: 'talk', down: false })
  }

  function register(accelerator, fn) {
    try {
      return shortcuts.register(accelerator, fn)
    } catch (err) {
      console.error('call keys:', err.message)
      return false
    }
  }

  function setMute(accelerator) {
    if (accelerator === mute) return
    if (mute) shortcuts.unregister(mute)
    mute =
      typeof accelerator === 'string' && accelerator && register(accelerator, onMute)
        ? accelerator
        : null
  }

  function setTalk(code) {
    const keycode = code ? keycodeOf(code, keys) : null
    if (keycode !== null && keycode === talk) return 'on'
    stopHook()
    if (!code) return 'off'
    if (!hook) return 'window'
    if (keycode === null) return 'off'
    if (!trusted(false)) return 'permission'
    try {
      hook.on('keydown', onDown)
      hook.on('keyup', onUp)
      hook.start()
    } catch (err) {
      console.error('push to talk:', err.message)
      hook.removeListener('keydown', onDown)
      hook.removeListener('keyup', onUp)
      return 'window'
    }
    talk = keycode
    return 'on'
  }

  function stopHook() {
    if (talk === null) return
    talk = null
    hook.removeListener('keydown', onDown)
    hook.removeListener('keyup', onUp)
    try {
      hook.stop()
    } catch (err) {
      console.error('push to talk:', err.message)
    }
    if (held) send({ action: 'talk', down: false })
    held = false
  }

  function set(wanted) {
    setMute(wanted?.mute ?? null)
    const talking = setTalk(wanted?.talk ?? null)
    return { mute: mute ? 'on' : wanted?.mute ? 'taken' : 'off', talk: talking }
  }

  function free(accelerator) {
    if (accelerator === mute) return true
    if (!register(accelerator, () => {})) return false
    shortcuts.unregister(accelerator)
    return true
  }

  // macOS shows its prompt once per app: from the second ask on, System Settings opens
  function access(ask = false) {
    if (trusted(ask && !asked)) return true
    if (ask && asked) openAccess()
    if (ask) asked = true
    return false
  }

  return { set, free, access }
}

// under Wayland the hook would only hear X11 windows, so the window listens instead
function hookOf() {
  if (process.env.XDG_SESSION_TYPE === 'wayland') return null
  try {
    return require('uiohook-napi')
  } catch (err) {
    console.error('push to talk:', err.message)
    return null
  }
}

function init({
  getWindow,
  electron = require('electron'),
  fromApp = require('./guard').fromApp,
  platform = process.platform,
  uiohook = hookOf()
}) {
  const keys = create({
    shortcuts: electron.globalShortcut,
    hook: uiohook?.uIOhook || null,
    keys: uiohook?.UiohookKey || {},
    // a key held in another app reaches Capy only with Accessibility on a Mac
    trusted: (ask) =>
      platform !== 'darwin' || electron.systemPreferences.isTrustedAccessibilityClient(ask),
    openAccess: () => electron.shell.openExternal(ACCESSIBILITY).catch(() => {}),
    send: (key) => {
      const win = getWindow()
      if (win && !win.isDestroyed()) win.webContents.send('call:key', key)
    }
  })
  const ipc = electron.ipcMain
  const watched = new WeakSet()
  const release = () => keys.set(null)
  ipc.handle('call:keys', (evt, wanted) => {
    if (!fromApp(evt)) return null
    if (!watched.has(evt.sender)) {
      watched.add(evt.sender)
      evt.sender.on('did-start-navigation', (event) => {
        if (event.isMainFrame && !event.isSameDocument) release()
      })
      evt.sender.on('render-process-gone', release)
      evt.sender.on('destroyed', release)
    }
    return keys.set(wanted)
  })
  ipc.handle('call:free-shortcut', (evt, accelerator) =>
    fromApp(evt) && typeof accelerator === 'string' ? keys.free(accelerator) : false
  )
  ipc.handle('call:talk-access', (evt, ask) => (fromApp(evt) ? keys.access(ask === true) : false))
  electron.app.on('will-quit', () => keys.set(null))
  return keys
}

module.exports = { create, init, keycodeOf }
