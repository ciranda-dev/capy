// CAPY_TEST_HIDDEN=1 (the default of `npm run e2e`): the run never shows on the screen nor takes
// the front from whoever uses this computer. Every window of the app is made with show: false
// (main.js, shell.js, savepdf.js) and stays that way: Chromium still lays it out, paints it and
// captures it. Background throttling stays off in every page, whatever the app asks (it reads back
// what it asked): an unshown page with it on is hidden for Chromium, its timers slowed, while the
// page it stands for is on a screen.
// What the app and the scenarios ask of a window (show, hide, focus, minimize) is kept here as a
// screen would answer it, and the window that has "the front" is one for the whole run: the role
// that took it last (a file in the work dir), its page focused as DevTools focuses a page in the
// background (Emulation.setFocusEmulationEnabled). No Dock icon (macOS), no app activation, no
// native full screen (the page's own still works), no menu popping up (it says it showed and
// closed as a real one does), DevTools only in an unshown window, and no system notification (its
// text goes to the role's log). A message box gets its cancel answer, said in the run's output; a save or open
// dialog the scenario didn't answer itself fails the role, as one left open on a screen would.
const fs = require('fs')
const { app, BrowserWindow, Menu, Notification, dialog } = require('electron')

const POLL = 200
const MAC = process.platform === 'darwin'

let holdFront = (win, run) => run()

function hideWindows({ role, frontFile, out }) {
  const log = out.file
  if (MAC) app.dock.hide()
  app.focus = () => {}

  app.on('web-contents-created', (evt, contents) => {
    let asked = contents.getBackgroundThrottling()
    contents.setBackgroundThrottling(false)
    contents.setBackgroundThrottling = (allowed) => {
      asked = allowed
    }
    contents.getBackgroundThrottling = () => asked
    const openDevTools = contents.openDevTools.bind(contents)
    contents.openDevTools = (opts) => {
      if (!contents.isDevToolsOpened()) {
        const host = new BrowserWindow({ show: false })
        contents.setDevToolsWebContents(host.webContents)
        contents.once('devtools-closed', () => host.destroy())
      }
      openDevTools({ ...opts, mode: 'detach', activate: false })
    }
  })
  // A page's requestFullscreen() then stays in the page (Electron's SetFullScreen returns early)
  app.on('browser-window-created', (evt, win) => win.setFullScreenable(false))

  const states = new WeakMap()
  const held = new WeakSet()
  let front = null

  const state = (win) => {
    if (!states.has(win)) states.set(win, { visible: false, minimized: false })
    return states.get(win)
  }

  async function emulateFocus(win, enabled) {
    if (win.isDestroyed()) return false
    try {
      const dbg = win.webContents.debugger
      if (!dbg.isAttached()) dbg.attach('1.3')
      await dbg.sendCommand('Emulation.setFocusEmulationEnabled', { enabled })
      return true
    } catch (err) {
      log('hidden: focus emulation failed: ' + err.message)
      return false
    }
  }

  function takeFront(win) {
    try {
      fs.writeFileSync(frontFile, role)
    } catch (err) {
      out.fail('hidden: the run has no front window any more: ' + err.message)
    }
    if (front === win) return
    const last = front
    front = win
    if (last) loseFront(last)
    emulateFocus(win, true).then((ok) => {
      if (!ok && front === win) front = null // the next show() or focus() tries again
    })
    win.emit('focus')
  }

  function loseFront(win) {
    if (front === win) front = null
    if (win.isDestroyed()) return
    if (!held.has(win)) emulateFocus(win, false)
    win.emit('blur')
  }

  // Another role took the front: this one's window is in the back now
  let unread = false
  setInterval(() => {
    if (!front) return
    let holder = role
    try {
      holder = fs.readFileSync(frontFile, 'utf8')
    } catch (err) {
      if (!unread) out.fail('hidden: the front file: ' + err.message)
      unread = true
    }
    if (holder !== role) loseFront(front)
  }, POLL).unref()

  // The page stays focused while `run` goes, as a click keeps a window in front (main.js asFront)
  holdFront = async (win, run) => {
    held.add(win)
    try {
      if (!(await emulateFocus(win, true))) throw new Error('hidden: the page could not be focused')
      return await run()
    } finally {
      held.delete(win)
      if (front !== win) emulateFocus(win, false)
    }
  }

  // As Electron answers: a minimized window isn't visible on macOS, and focus() leaves it be
  const proto = BrowserWindow.prototype
  proto.isVisible = function () {
    const s = state(this)
    return s.visible && !(MAC && s.minimized)
  }
  proto.isMinimized = function () {
    return state(this).minimized
  }
  proto.isFocused = function () {
    return front === this
  }
  proto.restore = function () {
    const s = state(this)
    if (!s.minimized) return
    s.minimized = false
    this.emit('restore')
  }
  proto.showInactive = function () {
    const s = state(this)
    this.restore()
    if (s.visible) return
    s.visible = true
    this.emit('show')
  }
  proto.show = function () {
    this.showInactive()
    takeFront(this)
  }
  proto.focus = function () {
    const s = state(this)
    if (s.visible && !s.minimized) takeFront(this)
  }
  proto.hide = function () {
    const s = state(this)
    if (!s.visible) return
    s.visible = false
    if (front === this) loseFront(this)
    this.emit('hide')
  }
  proto.minimize = function () {
    const s = state(this)
    if (s.minimized) return
    s.minimized = true
    if (front === this) loseFront(this)
    this.emit('minimize')
  }
  proto.moveTop = () => {}
  proto.flashFrame = () => {}

  const menus = new WeakMap() // a menu "up" -> its popup's callback
  Menu.prototype.popup = function (opts = {}) {
    log('hidden: a menu, not shown: ' + this.items.map((item) => item.label).join(' · '))
    menus.set(this, opts.callback)
    setImmediate(() => this.emit('menu-will-show', {}))
  }
  Menu.prototype.closePopup = function () {
    if (!menus.has(this)) return
    const callback = menus.get(this)
    menus.delete(this)
    this.emit('menu-will-close', {})
    if (callback) callback()
  }

  Notification.prototype.show = function () {
    log(`hidden: a system notification, not shown: ${this.title} — ${this.body}`)
  }
  // Electron's answer when none is set: the first button named Cancel or No, else the first
  const cancelOf = (opts) =>
    opts.cancelId ??
    Math.max(
      0,
      (opts.buttons || []).findIndex((b) => /^(cancel|no)$/i.test(b))
    )
  const optsOf = (args) => (args.length > 1 ? args[1] : args[0]) || {}
  const answer = (name, opts) => {
    const response = cancelOf(opts)
    out.log(`hidden: dialog.${name} "${opts.message}" not shown, answered button ${response}`)
    return response
  }
  dialog.showMessageBox = (...args) =>
    Promise.resolve({ response: answer('showMessageBox', optsOf(args)), checkboxChecked: false })
  dialog.showMessageBoxSync = (...args) => answer('showMessageBoxSync', optsOf(args))
  // A scenario that needs a save or open dialog answers it itself (as big-files.js does for Save)
  const unanswered = (name, canceled) => () => {
    out.fail(`hidden: dialog.${name} asked, and the scenario gave it no answer`)
    return canceled
  }
  dialog.showOpenDialog = () =>
    Promise.resolve(unanswered('showOpenDialog', { canceled: true, filePaths: [] })())
  dialog.showSaveDialog = () =>
    Promise.resolve(unanswered('showSaveDialog', { canceled: true, filePath: '' })())
  dialog.showOpenDialogSync = unanswered('showOpenDialogSync', undefined)
  dialog.showSaveDialogSync = unanswered('showSaveDialogSync', undefined)
  dialog.showErrorBox = (title, content) =>
    out.log(`hidden: error box not shown: ${title} — ${content}`)
}

module.exports = { hideWindows, holdFront: (win, run) => holdFront(win, run) }
