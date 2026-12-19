// Sharing a screen in a call. On macOS 15 and later the system has a picker of its own
// (ScreenCaptureKit's) and Capy uses it: the window's getDisplayMedia opens it (Electron's
// `useSystemPicker`, session.setDisplayMediaRequestHandler), and Capy only gets the one thing
// picked, with no Screen Recording permission. Elsewhere there is no such picker: main lists the
// screens and windows with desktopCapturer, the window's own picker shows them, and the one
// picked answers the window's next getDisplayMedia. Either way without system audio. Before
// macOS 15 that needs Screen Recording, which only System Settings can give: until then
// desktopCapturer lists nothing and the picker says where to turn it on.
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
const CHOICE_FOR = 60000 // ms a pick (or macOS's picker, asked for) waits for the window's getDisplayMedia
const PRIVACY = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'

let mainWindow = () => null
let protecting = () => false // a secure room is on screen: nothing is shared
let chosen = null // { id, at }: what the next getDisplayMedia shares
// macOS's own picker: Electron has it from macOS 15 on (its own check is the same version). Once
// Electron answered a request here while it was asked for, this Mac has none, and Capy's picker
// takes over for the rest of the run
let systemPicker = isMac && majorVersion() >= 15
let armed = null // the timer while the next getDisplayMedia opens macOS's picker

function init({ getWindow, isProtecting = () => false }) {
  mainWindow = getWindow
  protecting = isProtecting

  // 'system' when the share opens macOS's picker, 'capy' when the window shows its own
  ipcMain.handle('screen:picker', (evt) => (fromMain(evt) && systemPicker ? 'system' : 'capy'))
  ipcMain.handle('screen:sources', (evt) => (fromMain(evt) && !protecting() ? sources() : []))
  // An id from screen:sources, 'system' for macOS's picker, or 'none' once the share started or
  // was given up
  ipcMain.handle('screen:choose', (evt, id) => {
    if (!fromMain(evt) || typeof id !== 'string') return false
    if (id === 'none') {
      chosen = null
      disarm()
      return true
    }
    if (protecting()) return false
    if (id === 'system') return arm()
    chosen = { id, at: Date.now() }
    return true
  })
  ipcMain.handle('screen:access', () => access())
  ipcMain.handle('screen:openSettings', (evt) => {
    if (fromMain(evt) && isMac) shell.openExternal(PRIVACY).catch(() => {})
  })

  answer(false)
}

// Only a pick made a moment ago is shared: one in Capy's picker, or macOS's picker opened by the
// Share a person pressed. Anything else is refused
function answer(system) {
  session.defaultSession.setDisplayMediaRequestHandler(
    onRequest,
    system ? { useSystemPicker: true } : undefined
  )
}

async function onRequest(request, callback) {
  if (armed) {
    // macOS's picker was asked for and Electron came here instead: there is none on this Mac
    systemPicker = false
    disarm()
    return callback({})
  }
  const pick = chosen
  chosen = null
  if (!pick || Date.now() - pick.at > CHOICE_FOR || protecting()) return callback({})
  try {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'] })
    const source = list.find((item) => item.id === pick.id)
    callback(source ? { video: source } : {})
  } catch {
    callback({})
  }
}

// The next getDisplayMedia opens macOS's picker, for a minute at most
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

// [{ id, name, kind: 'screen' | 'window', thumbnail, icon }], thumbnails and icons as data
// URLs. Empty when macOS hasn't given Screen Recording. Never asked for where macOS's picker is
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

// 'granted', 'denied', 'not-determined', 'restricted' or 'unknown'; elsewhere than macOS, and
// where macOS's own picker asks, there is nothing to ask for
function access() {
  if (!isMac || systemPicker) return 'granted'
  return systemPreferences.getMediaAccessStatus('screen')
}

// The macOS version's first number (process.getSystemVersion: "15.1.0"), 0 when unknown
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

module.exports = { init }
