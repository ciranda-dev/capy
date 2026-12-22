const {
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  session,
  systemPreferences,
  shell
} = require('electron')

const isMac = process.platform === 'darwin'
const THUMBNAIL = { width: 480, height: 270 }
const CHOICE_FOR = 60000
const PRIVACY = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'

let mainWindow = () => null
let protecting = () => false
let chosen = null
let systemPicker = isMac && majorVersion() >= 15
let armed = null
let shown = null

function init({ getWindow, isProtecting = () => false }) {
  mainWindow = getWindow
  protecting = isProtecting

  ipcMain.handle('screen:picker', (evt) => (fromMain(evt) && systemPicker ? 'system' : 'capy'))
  ipcMain.handle('screen:sources', (evt) => (fromMain(evt) && !protecting() ? sources() : []))
  ipcMain.handle('screen:choose', (evt, id, sound) => {
    if (!fromMain(evt) || typeof id !== 'string') return false
    if (id === 'none') {
      chosen = null
      disarm()
      return true
    }
    if (protecting()) return false
    shown = null
    if (id === 'system') return arm()
    chosen = { id, at: performance.now(), sound: sound === true }
    return true
  })
  ipcMain.handle('screen:access', () => access())
  ipcMain.handle('screen:openSettings', (evt) => {
    if (fromMain(evt) && isMac) shell.openExternal(PRIVACY).catch(() => {})
  })

  answer(false)
}

function answer(system) {
  session.defaultSession.setDisplayMediaRequestHandler(
    onRequest,
    system ? { useSystemPicker: true } : undefined
  )
}

async function onRequest(request, callback) {
  if (armed) {
    systemPicker = false
    disarm()
    return callback({})
  }
  const pick = chosen
  chosen = null
  if (!pick || performance.now() - pick.at > CHOICE_FOR || protecting()) return callback({})
  try {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'] })
    const source = list.find((item) => item.id === pick.id)
    if (source?.id.startsWith('screen:')) shown = source.display_id || null
    // Electron answers loopback without Capy's own sound when the page asks restrictOwnAudio
    const audio = pick.sound && request.audioRequested && !isMac ? { audio: 'loopback' } : {}
    callback(source ? { video: source, ...audio } : {})
  } catch {
    callback({})
  }
}

function arm() {
  if (!systemPicker) return false
  clearTimeout(armed)
  armed = setTimeout(disarm, CHOICE_FOR)
  answer(true)
  return true
}

function disarm() {
  if (!armed) return
  clearTimeout(armed)
  armed = null
  answer(false)
}

async function sources() {
  if (systemPicker) return []
  let list
  try {
    list = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: THUMBNAIL,
      fetchWindowIcons: true
    })
  } catch {
    return []
  }
  // Capy's own windows are never offered: a secure room could be on one of them
  const own = new Set(BrowserWindow.getAllWindows().map((win) => win.getMediaSourceId()))
  return list
    .filter((source) => source.name && !own.has(source.id))
    .map((source) => ({
      id: source.id,
      name: source.name,
      kind: source.id.startsWith('screen:') ? 'screen' : 'window',
      thumbnail: source.thumbnail.isEmpty() ? null : source.thumbnail.toDataURL(),
      icon: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : null
    }))
}

function access() {
  if (!isMac || systemPicker) return 'granted'
  return systemPreferences.getMediaAccessStatus('screen')
}

function majorVersion() {
  try {
    return Number.parseInt(String(process.getSystemVersion()).split('.')[0], 10) || 0
  } catch {
    return 0
  }
}

function fromMain(evt) {
  const win = mainWindow()
  return !!win && !win.isDestroyed() && evt.sender === win.webContents
}

function sharedDisplay() {
  return shown
}

module.exports = { init, sharedDisplay }
