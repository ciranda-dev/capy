const path = require('path')
const { dialog, ipcMain } = require('electron')

let mainWindow = () => null
let protecting = () => false
let lastFolder = null

function init({ getWindow, isProtecting = () => false }) {
  mainWindow = getWindow
  protecting = isProtecting
  ipcMain.handle('pdf:pick', (evt, words) => {
    if (!fromMain(evt)) return { ok: false, reason: 'unreadable' }
    if (protecting()) return { ok: false, reason: 'secure' }
    return pick(words)
  })
}

async function pick(words = {}) {
  const win = mainWindow()
  if (!win || win.isDestroyed()) return { ok: false, reason: 'unreadable' }
  const picked = await dialog.showOpenDialog(win, {
    title: typeof words?.title === 'string' ? words.title.slice(0, 100) : undefined,
    defaultPath: lastFolder || undefined,
    properties: ['openFile'],
    filters: [
      {
        name: typeof words?.filter === 'string' ? words.filter.slice(0, 40) : 'PDF',
        extensions: ['pdf']
      }
    ]
  })
  if (picked.canceled || picked.filePaths.length === 0) return { ok: false, reason: 'cancelled' }
  const file = picked.filePaths[0]
  if (!path.isAbsolute(file)) return { ok: false, reason: 'unreadable' }
  lastFolder = path.dirname(file)
  if (protecting()) return { ok: false, reason: 'secure' }
  return { ok: true, path: file, name: path.basename(file).replace(/\.pdf$/i, '') || 'PDF' }
}

function fromMain(evt) {
  const win = mainWindow()
  return !!win && !win.isDestroyed() && evt.sender === win.webContents
}

module.exports = { init, pick }
