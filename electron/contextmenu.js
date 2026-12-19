// The right-click menu: the system's own menu, with what Capy can copy in it. The window says
// what the right-click found and main shows a native Menu; what only a page can do (a photo as
// a PNG) goes back to the window. A secure room has no menu: main refuses while one is on screen.
const { app, BrowserWindow, Menu, clipboard, ipcMain } = require('electron')
const guard = require('./guard')
const shell = require('./shell')

let isProtecting = () => false
let shown = 0 // the menus main showed, for the tests
let last = null // the menu on screen, for the tests

function init({ isProtecting: protecting }) {
  isProtecting = protecting
  // What the window found: its own menu, in the app's words
  ipcMain.handle('app:context-menu', (evt, request) => {
    if (!guard.fromApp(evt)) return false
    if (isProtecting()) return false // nothing leaves a secure room
    const items = clean(request?.items)
    if (!items.length) return false
    show(BrowserWindow.fromWebContents(evt.sender), evt.sender, items)
    return true
  })
  // A page that asks for no menu of its own (the menu-bar popover): the system's items
  app.on('browser-window-created', (event, win) => watch(win))
  for (const win of BrowserWindow.getAllWindows()) watch(win)
}

function watch(win) {
  win.webContents.on('context-menu', (evt, params) => {
    if (isProtecting()) return
    const items = standard(params)
    if (!items.length) return
    show(win, win.webContents, items)
  })
}

function show(win, contents, items) {
  const menu = Menu.buildFromTemplate(
    items.map((item) => ({
      label: item.label,
      click: () => {
        close(menu, win)
        run(contents, item)
      }
    }))
  )
  last = menu
  shown++
  try {
    menu.popup({ window: win })
  } catch {
    close(menu, win)
  }
  return menu
}

// closePopup(), not close(): Electron's Menu has no close(), and a menu left up holds the app's quit
function close(menu, win) {
  try {
    if (win && !win.isDestroyed()) menu.closePopup(win)
    else menu.closePopup()
  } catch {}
}

function run(contents, item) {
  if (isProtecting()) return // a secure room came on while the menu was open
  if (contents.isDestroyed()) return // its window closed while the menu was open
  switch (item.id) {
    case 'copy':
      contents.copy()
      return
    case 'cut':
      contents.cut()
      return
    case 'paste':
      contents.paste()
      return
    case 'selectAll':
      contents.selectAll()
      return
    case 'copy-text':
    case 'copy-link':
      clipboard.writeText(String(item.value || '')).catch(() => {}) // a promise since Electron 44
      return
    default:
      // What only the window can do: a photo, as a PNG it drew
      contents.send('app:context-command', { id: item.id, value: item.value })
  }
}

// What the window asked for, kept to what a menu can hold
function clean(items) {
  if (!Array.isArray(items)) return []
  return items
    .filter((item) => item && typeof item.id === 'string' && typeof item.label === 'string')
    .slice(0, 12)
    .map((item) => ({
      id: item.id.slice(0, 40),
      label: item.label.slice(0, 80),
      value: typeof item.value === 'string' ? item.value.slice(0, 100000) : undefined
    }))
}

function standard(params) {
  const items = []
  if (params.selectionText) items.push({ id: 'copy', label: shell.t('Copy') })
  if (params.isEditable) {
    items.push({ id: 'cut', label: shell.t('Cut') })
    items.push({ id: 'paste', label: shell.t('Paste') })
    items.push({ id: 'selectAll', label: shell.t('Select All') })
  }
  if (params.linkURL) {
    items.push({ id: 'copy-link', label: shell.t('Copy link'), value: params.linkURL })
  }
  return items
}

function shownCount() {
  return shown
}

function lastMenu() {
  return last
}

module.exports = { init, shownCount, lastMenu }
