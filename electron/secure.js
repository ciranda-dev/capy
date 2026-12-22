const { app, BrowserWindow, ipcMain, safeStorage } = require('electron')
const { execFile } = require('child_process')
const path = require('path')
const report = require('./report')
const { sealAnswer } = require('./seal')

let on = false
let room = false
let mainWindow = () => null
let onChange = null

function init({ getWindow, onChange: changed }) {
  mainWindow = getWindow
  onChange = changed
  ipcMain.handle('secure:protect', (evt, value, why = value) => {
    const win = mainWindow()
    if (!win || win.isDestroyed() || evt.sender !== win.webContents) return false
    set(value === true, value === true && why !== false)
    return on
  })
  app.on('browser-window-created', (event, win) => {
    apply(win)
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
  win.setContentProtection(on || win.capyUncaptured === true)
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
    const { ref } = message
    sealAnswer(message, safeStorage).then(
      (answer) => reply({ type: 'sealed', ref, ...answer }),
      () => reply({ type: 'sealed', ref, ok: false, reason: 'failed' })
    )
  }
}

function isForMain(data) {
  const head = data.subarray(0, 32).toString()
  return head.startsWith(BACKUP_EXCLUDE) || head.startsWith(SEAL)
}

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

function why(err) {
  if (err.killed) return 'tmutil timed out'
  if (typeof err.code === 'number') return `tmutil exited with ${err.code}`
  return String(err.code || 'tmutil failed')
}

module.exports = { init, isProtecting, onWorkerData, isForMain }
