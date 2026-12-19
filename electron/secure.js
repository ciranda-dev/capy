// Content protection (an Electron API; the Pear docs don't cover it) keeps every Capy window out of screenshots, screen
// recordings and screen shares: macOS and Windows honour it, Linux has no such thing. While it's on, DevTools are closed
// as soon as they open, on every window. Nothing here stops a camera pointed at the screen, or an app that ignores the request
const { app, BrowserWindow, ipcMain, safeStorage } = require('electron')
const { execFile } = require('child_process')
const path = require('path')
const report = require('./report')
const { sealAnswer } = require('./seal')

let on = false
let room = false // a secure room is why, not only a screen with the recovery words
let mainWindow = () => null
let onChange = null // told when the protection comes or goes (the Edit menu)

function init({ getWindow, onChange: changed }) {
  mainWindow = getWindow
  onChange = changed
  // value: out of screenshots; why: a secure room is on screen (an older page's one argument
  // counts as one)
  ipcMain.handle('secure:protect', (evt, value, why = value) => {
    const win = mainWindow()
    if (!win || win.isDestroyed() || evt.sender !== win.webContents) return false
    set(value === true, value === true && why !== false)
    return on
  })
  app.on('browser-window-created', (event, win) => {
    apply(win)
    // A page that loads again (View → Reload) starts over knowing no secure room: it says so
    // when it shows one, and until then nothing keeps its menu and Edit menu shut
    win.webContents.on('did-start-loading', () => {
      const main = mainWindow()
      if (on && main && !main.isDestroyed() && win.webContents === main.webContents) set(false)
    })
  })
}

function set(value, forRoom = value) {
  on = value
  room = forRoom
  for (const win of BrowserWindow.getAllWindows()) apply(win)
  if (onChange) onChange(on, room)
}

function apply(win) {
  if (win.isDestroyed()) return
  win.setContentProtection(on)
  if (!on) return
  win.webContents.closeDevTools()
  if (win.capySecureWatch) return
  win.capySecureWatch = true
  win.webContents.on('devtools-opened', () => {
    if (on) win.webContents.closeDevTools()
  })
}

function isProtecting() {
  return on
}

// What the main worker asks of main for its secure rooms, and the seal it also asks for a linked device's file and the
// 24 words: on its pipe only, so nothing else can ask. reply(message) answers on that pipe. Nothing here logs what it seals
const BACKUP_EXCLUDE = '{"type":"backup-exclude"'
const SEAL = '{"type":"seal"'
const MAX_FRAME = 64 * 1024

function onWorkerData(data, { root, reply }) {
  if (data.length > MAX_FRAME || !isForMain(data)) return
  let message = null
  try {
    message = JSON.parse(data.toString())
  } catch {
    return
  }
  if (message?.type === 'backup-exclude') excludeFromBackup(message.dir, root)
  if (message?.type === 'seal') {
    // Answered once the keychain has (Electron 45's safeStorage answers in promises); the worker
    // matches each answer to its ask by ref
    const { ref } = message
    sealAnswer(message, safeStorage).then(
      (answer) => reply({ type: 'sealed', ref, ...answer }),
      () => reply({ type: 'sealed', ref, ok: false, reason: 'failed' })
    )
  }
}

// A frame for main, not the window: a seal carries a room's key, a device's key or the 24 words,
// so main keeps it to itself
function isForMain(data) {
  const head = data.subarray(0, 32).toString()
  return head.startsWith(BACKUP_EXCLUDE) || head.startsWith(SEAL)
}

// A secure room stays out of backups. The worker says each secure room's directory as it makes or opens one
// ({ type: 'backup-exclude', dir }); on a Mac main marks it with `tmutil addexclusion`, the per-item exclusion any user
// may set (nothing moves, and an older Capy reads the room as before). Bare can't set it (bare-fs has no xattr), so main
// runs it. Only a directory inside the app's storage (root) is marked. Windows and Linux have no such per-folder mark.
// A mark that fails goes to the error log and the room goes on as it is
const TMUTIL = '/usr/bin/tmutil'

function excludeFromBackup(dir, root) {
  if (process.platform !== 'darwin' || typeof dir !== 'string' || !isInside(root, dir)) return
  execFile(TMUTIL, ['addexclusion', path.resolve(dir)], { timeout: 10000 }, (err) => {
    if (!err) return
    report.onError(new Error(`A secure room could not be kept out of backups: ${why(err)}`))
  })
}

function isInside(root, dir) {
  if (!path.isAbsolute(dir)) return false
  const relative = path.relative(path.resolve(root), path.resolve(dir))
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

// What went wrong, without the path (it names the room)
function why(err) {
  if (err.killed) return 'tmutil timed out'
  if (typeof err.code === 'number') return `tmutil exited with ${err.code}`
  return String(err.code || 'tmutil failed')
}

module.exports = { init, isProtecting, onWorkerData, isForMain }
