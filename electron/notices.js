// Settings → About → Open-source licenses (16aa): the notices
// scripts/notices.js wrote into this app when it was packaged (licenses.json, read here and
// handed to the window as it is), the two files a person can open in the system's own viewer
// (THIRD-PARTY-NOTICES.txt, and Chromium's LICENSES.chromium.html, which Electron ships), and the
// macOS About panel's copyright and credits. Everything is this app's own files: nothing here
// goes online, and the window never names a path.
const { app, ipcMain, shell } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')

const COPYRIGHT = 'Copyright © 2026 Ciranda. Licensed under the AGPL-3.0-only.'

let mainWindow = () => null
let notices = null // what licenses.json says, read once

function init({ getWindow }) {
  mainWindow = getWindow
  ipcMain.handle('app:licenses', (evt) => (fromMain(evt) ? read() : null))
  // 'notices' | 'chromium': { ok } once the system opened it, else { ok: false, path } so the
  // window can say where the file is
  ipcMain.handle('app:open-notice', async (evt, which) => {
    if (!fromMain(evt)) return { ok: false }
    const file = fileOf(which)
    if (!file) return { ok: false }
    const error = await shell.openPath(file).catch((err) => err.message || 'failed')
    return error ? { ok: false, path: file } : { ok: true }
  })
  aboutPanel((text) => text)
}

// The About panel of the app menu (macOS): who it is from, and where its licenses are, in the
// app's language (electron/shell.js calls it again with the words of the one picked)
function aboutPanel(t) {
  try {
    app.setAboutPanelOptions({
      applicationName: app.getName(),
      applicationVersion: app.getVersion(),
      copyright: COPYRIGHT,
      credits: t(
        'Built with Llama. Capy uses libraries from the FFmpeg project under the LGPLv2.1, and other open-source software: Settings → About → Open-source licenses.'
      )
    })
  } catch (err) {
    console.error('Could not set the About panel:', err.message)
  }
}

function read() {
  if (notices) return notices
  const file = path.join(app.getAppPath(), 'licenses.json')
  try {
    notices = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    // In development nothing was packaged: the same list, made from this checkout
    if (!app.isPackaged) notices = develop()?.notices || null
  }
  return notices
}

function fileOf(which) {
  if (which === 'notices') {
    const file = path.join(app.getAppPath(), 'THIRD-PARTY-NOTICES.txt')
    if (fs.existsSync(file)) return file
    if (app.isPackaged) return null
    const made = develop()
    if (!made) return null
    const dev = path.join(os.tmpdir(), 'capy-dev-THIRD-PARTY-NOTICES.txt')
    fs.writeFileSync(dev, made.render(made.notices))
    return dev
  }
  if (which === 'chromium') {
    // A Mac's in Capy.app/Contents/Resources (forge's extraResource), the others' beside Capy's
    // executable, and in development Electron's own
    const places = [
      path.join(process.resourcesPath || '', 'LICENSES.chromium.html'),
      path.join(path.dirname(process.execPath), 'LICENSES.chromium.html'),
      ...(app.isPackaged
        ? []
        : [
            path.join(
              app.getAppPath(),
              'node_modules',
              'electron',
              'dist',
              'LICENSES.chromium.html'
            )
          ])
    ]
    return places.find((file) => fs.existsSync(file)) || null
  }
  return null
}

// scripts/ is left out of the packaged app (forge.config.js): only a development run has it
function develop() {
  try {
    const script = require(path.join(app.getAppPath(), 'scripts', 'notices.js'))
    const { notices: made } = script.collect({ root: app.getAppPath() })
    return { notices: made, render: script.render }
  } catch (err) {
    console.error('Could not list the licenses:', err.message)
    return null
  }
}

function fromMain(evt) {
  const win = mainWindow()
  return !!win && !win.isDestroyed() && evt.sender === win.webContents
}

module.exports = { init, aboutPanel, COPYRIGHT }
