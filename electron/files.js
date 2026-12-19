const path = require('path')
const { app, dialog, ipcMain, shell } = require('electron')

const MAX_PICKED = 1000

let mainWindow = () => null
let protecting = () => false
const given = new Set()
let lastFolder = null

function init({ getWindow, isProtecting = () => false }) {
  mainWindow = getWindow
  protecting = isProtecting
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
  ipcMain.handle('files:save-to', async (evt, options) => {
    if (!fromMain(evt) || protecting()) return null
    const win = mainWindow()
    let downloads = ''
    try {
      downloads = app.getPath('downloads')
    } catch {}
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
