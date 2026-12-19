// The system's dialogs that pick what to upload (files, or a folder) and where a download goes, and showing a saved one
// in its folder. Main only asks the system and hands the paths to the window; the worker reads and writes the files itself.
// "Show in folder" opens only a place one of these dialogs gave, and nothing is opened with its app (a file from a peer could
// be anything). None of it while a secure room is on screen.
const path = require('path')
const { app, dialog, ipcMain, shell } = require('electron')

const MAX_PICKED = 1000 // files or folders in one pick (the worker's limit)

let mainWindow = () => null
let protecting = () => false
const given = new Set() // the places the save dialogs gave, which "Show in folder" may show
// The folder the last pick came from, in memory for this run: since Electron 43 the system's open dialog no longer
// remembers it and starts in Downloads
let lastFolder = null

function init({ getWindow, isProtecting = () => false }) {
  mainWindow = getWindow
  protecting = isProtecting
  // { folder, title }: files (several), or one folder. Answers [absolute paths], empty when
  // cancelled
  ipcMain.handle('files:pick', async (evt, options) => {
    if (!fromMain(evt) || protecting()) return []
    const folder = options?.folder === true
    const picked = await dialog.showOpenDialog(mainWindow(), {
      title: label(options?.title),
      defaultPath: lastFolder || undefined,
      properties: folder ? ['openDirectory'] : ['openFile', 'multiSelections']
    })
    if (picked.canceled) return []
    const files = picked.filePaths.filter((one) => path.isAbsolute(one)).slice(0, MAX_PICKED)
    if (files.length > 0) lastFolder = path.dirname(files[0])
    return files
  })
  // { name, folder, title }: where a file goes (the save dialog, its name proposed), or the
  // folder a downloaded folder goes in. Answers an absolute path, or null when cancelled
  ipcMain.handle('files:save-to', async (evt, options) => {
    if (!fromMain(evt) || protecting()) return null
    const win = mainWindow()
    let downloads = ''
    try {
      downloads = app.getPath('downloads')
    } catch {} // the system picks one
    let place = null
    if (options?.folder === true) {
      const picked = await dialog.showOpenDialog(win, {
        title: label(options?.title),
        defaultPath: downloads || undefined,
        properties: ['openDirectory', 'createDirectory']
      })
      place = picked.canceled ? null : picked.filePaths[0]
    } else {
      const name = typeof options?.name === 'string' ? options.name.replace(/[\\/]/g, '-') : ''
      const picked = await dialog.showSaveDialog(win, {
        title: label(options?.title),
        defaultPath: downloads && name ? path.join(downloads, name) : name || undefined,
        properties: ['createDirectory', 'showOverwriteConfirmation']
      })
      place = picked.canceled ? null : picked.filePath
    }
    if (!place || !path.isAbsolute(place)) return null
    given.add(place)
    return place
  })
  // A saved file or folder, shown in the system's file manager: only under a place a dialog
  // above gave in this run
  ipcMain.handle('files:show', (evt, place) => {
    if (!fromMain(evt) || typeof place !== 'string' || !path.isAbsolute(place)) return false
    const inside = [...given].some((one) => place === one || place.startsWith(one + path.sep))
    if (!inside) return false
    shell.showItemInFolder(place)
    return true
  })
}

function label(value) {
  return typeof value === 'string' ? value.slice(0, 120) : undefined
}

function fromMain(evt) {
  const win = mainWindow()
  return !!win && !win.isDestroyed() && evt.sender === win.webContents
}

module.exports = { init }
