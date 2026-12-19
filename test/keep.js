const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { create, trayExists, watcherOwned, fileStore } = require('../electron/keep')

// 11.27: closing the window keeps Capy in the tray on Windows and Linux. The module takes the
// window, the tray and the notification as arguments, so a fake window stands in for Electron's

function fakeWindow() {
  const handlers = {}
  const win = {
    handlers,
    visible: true,
    destroyed: false,
    throttling: true,
    on: (name, fn) => (handlers[name] = fn),
    emit: (name, ...args) => handlers[name]?.(...args),
    isDestroyed: () => win.destroyed,
    hide: () => (win.visible = false),
    webContents: { setBackgroundThrottling: (value) => (win.throttling = value) }
  }
  // What the close button does: a close event the handler may cancel
  win.close = () => {
    let prevented = false
    win.emit('close', { preventDefault: () => (prevented = true) })
    if (!prevented) win.destroyed = true
    return prevented
  }
  return win
}

function setup(options = {}) {
  const said = []
  const marks = new Set()
  const state = { enabled: true, tray: true, quitting: false, secure: false }
  const keeper = create({
    platform: 'win32',
    desktop: '',
    enabled: () => state.enabled,
    tray: () => state.tray,
    quitting: () => state.quitting,
    secureOpen: () => state.secure,
    notify: (title, body) => said.push({ title, body }),
    text: (english) => english,
    store: { has: (key) => marks.has(key), mark: (key) => marks.add(key) },
    ...options
  })
  const win = fakeWindow()
  keeper.attach(win)
  return { keeper, win, said, marks, state }
}

test('macOS: nothing changes, the window closes as it always did', (t) => {
  const { keeper, win, said, state } = setup({ platform: 'darwin' })
  t.is(keeper.keeps, false)
  t.is(keeper.trayUsable(), false)
  t.is(keeper.onClose(), false)
  t.is(Object.keys(win.handlers).length, 0, 'it listens to nothing')
  t.is(win.close(), false)
  t.is(win.destroyed, true)
  t.is(said.length, 0)
  t.is(state.enabled, true)
})

test('Windows: the close button hides the window and keeps it', (t) => {
  const { win, said } = setup()
  t.is(win.close(), true, 'the close is cancelled')
  t.is(win.destroyed, false, 'the window is still there')
  t.is(win.visible, false, 'hidden')
  t.is(win.throttling, false, 'a hidden call is not throttled')
  win.visible = true
  win.emit('show')
  t.is(win.throttling, true, 'shown, it throttles like any window')
  t.is(said.length, 1, 'the first time says Capy is still running')
  t.ok(said[0].body.includes('^ arrow'), 'and on Windows where the icon may be')
})

test('Windows: shown again during a call, the window stays unthrottled (1.0.18)', (t) => {
  let call = true
  const { win } = setup({ inCall: () => call })
  t.is(win.close(), true)
  t.is(win.throttling, false)
  win.visible = true
  win.emit('show')
  t.is(win.throttling, false, 'the call goes on: throttle.js turns it back on when it ends')
  call = false
  win.close()
  win.visible = true
  win.emit('show')
  t.is(win.throttling, true, 'no call: like any window')
})

test('Linux: the hint is the shorter one', (t) => {
  const { win, said } = setup({ platform: 'linux', desktop: 'KDE', run: asks(true) })
  t.is(win.close(), true)
  t.is(said[0].body, 'Capy is still running in the tray. Quit it from its menu.')
})

test('the hint is said once', (t) => {
  const { win, said } = setup()
  t.is(win.close(), true)
  win.emit('show')
  t.is(win.close(), true)
  t.is(said.length, 1)
})

test('the setting off: closing quits as today', (t) => {
  const { win, said, state } = setup()
  state.enabled = false
  t.is(win.close(), false)
  t.is(win.destroyed, true)
  t.is(said.length, 0)
})

test('a quit under way is never held back', (t) => {
  const { win, state } = setup()
  state.quitting = true
  t.is(win.close(), false)
  t.is(win.destroyed, true)
})

test('a secure room on screen: closing quits, nothing of it goes on in the tray', (t) => {
  const { win, state, said } = setup()
  state.secure = true
  t.is(win.close(), false)
  t.is(win.destroyed, true)
  t.is(said.length, 0)
})

test('Windows logging off or shutting down is never held up', (t) => {
  const first = setup()
  first.win.emit('query-session-end')
  t.is(first.win.close(), false)
  const second = setup()
  second.win.emit('session-end')
  t.is(second.win.close(), false)
})

test('no tray icon: closing quits, and says why once', (t) => {
  const { win, state, said } = setup()
  state.tray = false
  t.is(win.close(), false)
  t.is(said.length, 1)
  t.is(said[0].body, 'This desktop shows no system tray, so closing the window quits Capy.')
  const again = setup()
  again.state.tray = false
  again.marks.add('noTray')
  t.is(again.win.close(), false)
  t.is(again.said.length, 0, 'not again')
})

test('a destroyed window is left alone when hiding', (t) => {
  const { keeper, win } = setup()
  win.destroyed = true
  keeper.hide(win)
  t.is(win.visible, true)
  win.emit('show') // nothing to throttle either
  t.is(win.throttling, true)
})

test('trayExists: Windows always, Linux by its desktop and its watcher', (t) => {
  t.is(trayExists({ platform: 'win32' }), true)
  t.is(trayExists({ platform: 'darwin' }), false)
  t.is(trayExists({ platform: 'linux', desktop: 'GNOME', watcher: true }), true, 'extension on')
  t.is(trayExists({ platform: 'linux', desktop: 'ubuntu:GNOME', watcher: true }), true)
  t.is(trayExists({ platform: 'linux', desktop: 'GNOME', watcher: false }), false, 'plain GNOME')
  t.is(trayExists({ platform: 'linux', desktop: 'ubuntu:GNOME', watcher: null }), false)
  t.is(trayExists({ platform: 'linux', desktop: 'Budgie:GNOME', watcher: false }), true)
  t.is(trayExists({ platform: 'linux', desktop: 'KDE', watcher: false }), true)
  t.is(trayExists({ platform: 'linux', desktop: 'XFCE', watcher: null }), true, 'XEmbed')
  t.is(trayExists({ platform: 'linux' }), true, 'no desktop named')
})

// A fake execFile: the tools that answer, by file name
function runner(answers) {
  const calls = []
  const run = (file, args, options, done) => {
    calls.push(file)
    const answer = answers[file]
    if (answer === undefined) return done(new Error('ENOENT'))
    done(null, answer)
  }
  run.calls = calls
  return run
}

function asks(owned) {
  return runner({ gdbus: `(${owned},)\n` })
}

test('watcherOwned: gdbus, then dbus-send, then unknown', async (t) => {
  t.is(await watcherOwned(runner({ gdbus: '(true,)\n' })), true)
  t.is(await watcherOwned(runner({ gdbus: '(false,)\n' })), false)
  const fallback = runner({ 'dbus-send': 'method return\n   boolean true\n' })
  t.is(await watcherOwned(fallback), true)
  t.alike(fallback.calls, ['gdbus', 'dbus-send'])
  t.is(await watcherOwned(runner({ 'dbus-send': '   boolean false\n' })), false)
  t.is(await watcherOwned(runner({ gdbus: 'nonsense', 'dbus-send': 'nonsense' })), null)
  t.is(await watcherOwned(runner({})), null, 'no tool at all')
})

test('watcherOwned: the real tools, whatever this computer has', async (t) => {
  if (typeof process === 'undefined') {
    return t.pass("Bare has no child_process: Electron's main does")
  }
  const answer = await watcherOwned()
  t.ok(answer === true || answer === false || answer === null)
})

test('Linux: the bus decides, and is asked again no more than every 30 s', async (t) => {
  let time = 1000000
  const run = runner({ gdbus: '(false,)' })
  const { keeper, win, state } = setup({
    platform: 'linux',
    desktop: 'GNOME',
    run,
    now: () => time
  })
  state.enabled = true
  await keeper.refresh()
  t.is(keeper.trayUsable(), false, 'plain GNOME with no watcher')
  t.is(win.close(), false)
  t.is(run.calls.length, 1, 'asked at attach')
  win.emit('focus')
  await keeper.refresh()
  t.is(run.calls.length, 1, 'not again so soon')
  // the extension is switched on
  time += 31000
  const on = asks(true)
  const later = setup({ platform: 'linux', desktop: 'GNOME', run: on, now: () => time })
  await later.keeper.refresh()
  t.is(later.keeper.trayUsable(), true)
  t.is(later.win.close(), true, 'hidden in the tray')
})

test('Linux: a check under way is shared, and Windows never asks', async (t) => {
  const run = asks(true)
  const { keeper } = setup({ platform: 'linux', desktop: 'KDE', run })
  const first = keeper.refresh()
  const second = keeper.refresh()
  t.is(first, second, 'the same question')
  await first
  const windows = setup()
  await windows.keeper.refresh()
  t.is(windows.keeper.trayUsable(), true)
})

test("the defaults: this computer's own platform, desktop and clock", async (t) => {
  if (typeof process === 'undefined') return t.pass('Bare has no process, Electron main does')
  const keeper = create({
    platform: 'linux',
    run: asks(true),
    enabled: () => true,
    tray: () => true,
    quitting: () => false,
    secureOpen: () => false,
    notify: () => {},
    text: (english) => english,
    store: { has: () => true, mark: () => {} }
  })
  await keeper.refresh()
  t.is(keeper.trayUsable(), true)
  t.is(create({ platform: 'darwin' }).keeps, false)
  t.is(create({}).keeps, process.platform === 'win32' || process.platform === 'linux')
})

test('the store: a small file, and a folder that cannot be written is not an error', async (t) => {
  const dir = await t.tmp()
  const store = fileStore(dir)
  t.is(store.has('hint'), false)
  store.mark('hint')
  t.is(store.has('hint'), true)
  t.is(store.has('noTray'), false)
  store.mark('noTray')
  t.is(fileStore(dir).has('hint'), true, 'it stays')
  t.is(fileStore(dir).has('noTray'), true)
  const broken = fileStore(path.join(dir, 'missing', 'deeper'))
  broken.mark('hint')
  t.is(broken.has('hint'), false, 'nothing written, nothing said to have been')
  fs.writeFileSync(path.join(dir, 'keep-in-tray.json'), 'null')
  t.is(fileStore(dir).has('hint'), false, 'an empty file starts over')
  fs.writeFileSync(path.join(dir, 'keep-in-tray.json'), 'not json')
  t.is(fileStore(dir).has('hint'), false, 'a damaged file starts over')
})
