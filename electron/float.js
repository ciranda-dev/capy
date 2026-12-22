const NAME = 'capy-call'
const WIDTH = 320
const HEIGHT = 200
const MARGIN = 20
const OPTIONS = {
  width: WIDTH,
  height: HEIGHT,
  minWidth: 240,
  minHeight: 150,
  show: false,
  frame: false,
  resizable: true,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  skipTaskbar: true,
  alwaysOnTop: true,
  backgroundColor: '#0a0912',
  title: 'Capy'
}

function create({ screen, focused, app }) {
  let mini = null

  function watch(win) {
    win.webContents.setWindowOpenHandler(({ url, frameName }) =>
      url === 'about:blank' && frameName === NAME
        ? { action: 'allow', overrideBrowserWindowOptions: OPTIONS }
        : { action: 'deny' }
    )
    win.webContents.on('did-create-window', (child) => {
      close()
      mini = child
      child.setAlwaysOnTop(true, 'floating')
      // kept out of your own screen share: the others already see the call
      child.capyUncaptured = true
      child.setContentProtection(true)
      child.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: true,
        skipTransformProcessType: true
      })
      const { x, y, width, height } = screen.getDisplayMatching(win.getBounds()).workArea
      child.setPosition(x + width - WIDTH - MARGIN, y + height - HEIGHT - MARGIN)
      child.on('closed', () => {
        if (mini === child) mini = null
      })
      float()
    })
    for (const name of ['minimize', 'hide']) win.on(name, later)
    for (const name of ['focus', 'show', 'restore']) win.on(name, () => hide(win))
    // a page that reloads, crashes or closes can no longer drive the mini window
    win.on('closed', close)
    win.webContents.on('did-start-loading', close)
    win.webContents.on('render-process-gone', close)
  }

  // focus moves between Capy's own windows through a moment with none focused
  function later() {
    setImmediate(float)
  }

  function hide(win) {
    if (mini && !mini.isDestroyed() && !win.isMinimized()) mini.hide()
  }

  function close() {
    if (mini && !mini.isDestroyed()) mini.close()
    mini = null
  }

  function float() {
    if (mini && !mini.isDestroyed() && !mini.isVisible() && focused() === null) mini.showInactive()
  }

  app.on('browser-window-blur', later)
  return { watch }
}

function init({
  getWindow,
  ipc = require('electron').ipcMain,
  screen = require('electron').screen,
  focused = () => require('electron').BrowserWindow.getFocusedWindow(),
  app = require('electron').app,
  fromApp = require('./guard').fromApp
}) {
  const floating = create({ screen, focused, app })
  ipc.on('app:float-back', (evt) => {
    const win = getWindow()
    if (!fromApp(evt) || !win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
  return floating
}

module.exports = { create, init, NAME }
