const { app, dialog, ipcMain, session, shell } = require('electron')
const { createPage, sleep } = require('./page')

function createMain(win, out) {
  const { js } = createPage(win, out, '')

  async function focus({ pretend = true } = {}) {
    app.focus({ steal: true })
    win.show()
    win.focus()
    win.webContents.focus()
    for (let i = 0; i < 20; i++) {
      if (await js(() => document.hasFocus())) return true
      await sleep(100)
    }
    if (!pretend) return false
    await js(() => {
      window.Document.prototype.hasFocus = () => true
      window.dispatchEvent(new Event('focus'))
    })
    out.file('focus: pretended (another app is in front)')
    return true
  }

  async function asFront(run) {
    await focus()
    if (process.env.CAPY_TEST_HIDDEN === '1') return require('./hidden').holdFront(win, run)
    const dbg = win.webContents.debugger
    if (!dbg.isAttached()) dbg.attach('1.3')
    await dbg.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
    try {
      return await run()
    } finally {
      await dbg
        .sendCommand('Emulation.setFocusEmulationEnabled', { enabled: false })
        .catch(() => {})
    }
  }

  function fakeScreen({ name = 'E2E screen' } = {}) {
    ipcMain.removeHandler('screen:picker')
    ipcMain.handle('screen:picker', () => 'capy')
    ipcMain.removeHandler('screen:sources')
    ipcMain.handle('screen:sources', () => [
      { id: 'screen:e2e:0', name, kind: 'screen', thumbnail: null, icon: null }
    ])
    ipcMain.removeHandler('screen:access')
    ipcMain.handle('screen:access', () => 'granted')
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      callback({ video: request.frame })
    })
    out.file('screen: faked (the window shares its own frame)')
  }

  function fakeOpenDialog(file) {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] })
    out.file('open dialog: faked (picks ' + file + ')')
  }

  function fakeBrowser() {
    const opened = []
    shell.openExternal = (url) => {
      opened.push(url)
      out.file('browser: asked to open ' + url)
      return Promise.resolve()
    }
    out.file('browser: faked (shell.openExternal records the links)')
    return () => opened.slice()
  }

  return { focus, asFront, fakeScreen, fakeOpenDialog, fakeBrowser }
}

module.exports = { createMain }
