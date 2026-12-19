// Helpers that act in the main process: window focus, a screen to share without macOS's
// Screen Recording permission, and a browser that opens nothing
const { app, dialog, ipcMain, session, shell } = require('electron')
const { createPage, sleep } = require('./page')

function createMain(win, out) {
  const { js } = createPage(win, out, '')

  // Brings this app to the front with its window focused; resolves true when the page says
  // document.hasFocus(). Another app taking the front back can't be ruled out (every role is
  // an app of its own), so with `pretend` (the default) a page that still isn't focused after
  // 2s is told it is: document.hasFocus() answers true and a `focus` event fires. Read
  // receipts, for one, wait for a focused window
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

  // Runs `run` (a click on a Copy and the wait for the clipboard) with the page focused for
  // Chromium too: navigator.clipboard refuses a page whose window isn't in front, and focus()'s
  // pretending doesn't reach that check. The page is focused as DevTools does it
  // (Emulation.setFocusEmulationEnabled) and let go after. Resolves with what `run` resolves with
  async function asFront(run) {
    await focus()
    // a hidden run's front page is focused this way already, kept so while `run` goes (lib/hidden.js)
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

  // Sharing a screen with no Screen Recording permission: the picker lists one fake source and
  // getDisplayMedia gets this window's own frame, which needs no permission. This replaces main's
  // desktopCapturer listing and its answer to getDisplayMedia, so what it proves starts at the
  // picker in the window
  function fakeScreen({ name = 'E2E screen' } = {}) {
    // Capy's own picker, also on a macOS that has its own: that one can't be driven from here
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

  // Presenting a PDF: a native open dialog can't be driven from here, so the dialog gives the path
  // a person would have picked. Everything after it is the app's own path: main opens the file in
  // the PDF viewer and draws the pages
  function fakeOpenDialog(file) {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] })
    out.file('open dialog: faked (picks ' + file + ')')
  }

  // Links: shell.openExternal is replaced by a list of what it was given, so no real browser opens.
  // Everything before it is the app's own path (the window's click, bridge.openLink, main's checks
  // in electron/shell.js and electron/links.js). Resolves with a function that returns the links
  // opened so far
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
