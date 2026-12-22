const path = require('path')
const { BrowserWindow, ipcMain, screen } = require('electron')
const { sharedDisplay } = require('./screen')

const isMac = process.platform === 'darwin'
const TOOLS = new Set(['laser', 'pen'])
// the notch's height at the largest scaled resolution; it stays when a full screen app hides the menu bar
const NOTCH = 38

let mainWindow = () => null
let overlay = null
let forget = null

function init({ getWindow }) {
  mainWindow = getWindow
  ipcMain.handle('ink:open', (evt, where) => fromMain(evt) && open(where))
  ipcMain.on('ink:paint', (evt, message) => {
    if (fromMain(evt)) send('ink:paint', message)
  })
  ipcMain.on('ink:tool', (evt, state) => {
    if (fromMain(evt)) return use(state)
    if (!fromOverlay(evt)) return
    use(state)
    mainWindow()?.webContents.send('ink:tool', state)
  })
  ipcMain.on('ink:drawn', (evt, ink) => {
    if (fromOverlay(evt)) mainWindow()?.webContents.send('ink:drawn', ink)
  })
  ipcMain.on('ink:close', (evt) => {
    if (fromMain(evt)) close()
  })
}

// Linux has no way to keep the overlay out of the capture, so everyone would see the ink twice
function open({ surface, width, height, setup } = {}) {
  close()
  const main = mainWindow()
  const display = process.platform === 'linux' ? null : displayFor(surface, width, height)
  if (!display || !main) return false
  overlay = new BrowserWindow({
    ...display.bounds,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    enableLargerThanScreen: true,
    type: isMac ? 'panel' : undefined,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'ink-preload.js'),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true
    }
  })
  const win = overlay
  win.capyUncaptured = true
  win.setContentProtection(true)
  win.setIgnoreMouseEvents(true)
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  // the menu bar and a notch sit inside bounds: the toolbar goes below them
  const fit = (shown) => {
    if (win.isDestroyed()) return
    win.setBounds(shown.bounds)
    win.webContents.send('ink:safe', insetsOf(shown))
  }
  const moved = (evt, changed) => changed.id === display.id && fit(changed)
  screen.on('display-metrics-changed', moved)
  win.once('ready-to-show', () => {
    fit(display)
    win.showInactive()
  })
  win.webContents.once('did-finish-load', () => {
    win.webContents.send('ink:setup', setup)
    win.webContents.send('ink:safe', insetsOf(display))
  })
  win.on('closed', () => {
    screen.removeListener('display-metrics-changed', moved)
    if (overlay === win) overlay = null
  })
  // a dead overlay in drawing mode would hold every click on that display
  win.webContents.once('render-process-gone', () => overlay === win && close())
  win.on('unresponsive', () => overlay === win && close())
  const gone = () => close()
  main.once('closed', gone)
  main.webContents.once('did-start-loading', gone)
  main.webContents.once('render-process-gone', gone)
  forget = () => {
    if (main.isDestroyed()) return
    main.removeListener('closed', gone)
    main.webContents.removeListener('did-start-loading', gone)
    main.webContents.removeListener('render-process-gone', gone)
  }
  return win.loadFile(path.join(__dirname, '..', 'renderer', 'ink', 'index.html')).then(
    () => overlay === win,
    (err) => {
      console.error('ink overlay:', err.message)
      if (overlay === win) close()
      return false
    }
  )
}

function displayFor(surface, width, height) {
  const all = screen.getAllDisplays()
  const id = sharedDisplay()
  if (id !== null) return all.find((display) => String(display.id) === String(id)) || null
  if (surface !== 'monitor' || !(width > 0) || !(height > 0)) return null
  const fits = all.filter(
    (display) => Math.abs(display.size.width / display.size.height - width / height) < 0.02
  )
  return fits.length === 1 ? fits[0] : null
}

function insetsOf({ bounds, workArea, internal }) {
  return {
    top: Math.max(workArea.y - bounds.y, isMac && internal ? NOTCH : 0),
    left: workArea.x - bounds.x,
    right: bounds.x + bounds.width - workArea.x - workArea.width
  }
}

function use(state) {
  if (!overlay || overlay.isDestroyed()) return
  const drawing = TOOLS.has(state?.tool)
  overlay.setIgnoreMouseEvents(!drawing)
  overlay.setFocusable(drawing)
  if (drawing) overlay.focus()
  send('ink:tool', state)
}

function send(channel, message) {
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send(channel, message)
}

function close() {
  forget?.()
  forget = null
  const win = overlay
  overlay = null
  if (win && !win.isDestroyed()) win.destroy()
}

function fromMain(evt) {
  const win = mainWindow()
  return !!win && !win.isDestroyed() && evt.sender === win.webContents
}

function fromOverlay(evt) {
  return !!overlay && !overlay.isDestroyed() && evt.sender === overlay.webContents
}

module.exports = { init }
