const { app, ipcMain, shell } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')

const COPYRIGHT = 'Copyright © 2026 Ciranda. Licensed under the AGPL-3.0-only.'

let mainWindow = () => null
let notices = null

function init({ getWindow }) {
  mainWindow = getWindow
  ipcMain.handle('app:licenses', (evt) => (fromMain(evt) ? read() : null))
  ipcMain.handle('app:open-notice', async (evt, which) => {
    if (!fromMain(evt)) return { ok: false }
    const file = fileOf(which)
    if (!file) return { ok: false }
    const error = await shell.openPath(file).catch((err) => err.message || 'failed')
    return error ? { ok: false, path: file } : { ok: true }
  })
  aboutPanel((text) => text)
}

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
