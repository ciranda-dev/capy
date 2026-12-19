const test = require('brittle')
const { create, init } = require('../electron/throttle')

// while a call is on, Chromium doesn't throttle Capy's window when it is covered, minimized or
// hidden (a Keet user's report: on Windows a shared screen stalls with the window covered), and the
// window is told when it is out of sight, since its page then always says it is visible. The module
// takes the window as an argument, so a fake one stands in for Electron's

function fakeWindow() {
  const handlers = {}
  const loads = []
  const sent = []
  const win = {
    visible: true,
    minimized: false,
    destroyed: false,
    throttling: true,
    sent,
    on: (name, fn) => (handlers[name] = fn),
    emit: (name) => handlers[name]?.(),
    isDestroyed: () => win.destroyed,
    isVisible: () => win.visible,
    isMinimized: () => win.minimized,
    webContents: {
      setBackgroundThrottling: (value) => (win.throttling = value),
      send: (channel, message) => sent.push({ channel, message }),
      on: (name, fn) => loads.push([name, fn])
    },
    load: () => loads.forEach(([, fn]) => fn())
  }
  return win
}

test('a call turns throttling off, and its end back on', (t) => {
  const win = fakeWindow()
  const throttle = create({ getWindow: () => win })
  t.is(throttle.inCall(), false)
  throttle.setCall(true)
  t.is(throttle.inCall(), true)
  t.is(win.throttling, false, 'covered or minimized, the call goes on at pace')
  win.throttling = 'untouched'
  throttle.setCall(true)
  t.is(win.throttling, 'untouched', 'the same call says nothing new')
  throttle.setCall(false)
  t.is(throttle.inCall(), false)
  t.is(win.throttling, true, 'no call: like any window')
  throttle.setCall('yes')
  t.is(throttle.inCall(), false, 'only true is a call')
})

test('a call that ends with the window hidden in the tray leaves it as keep.js put it', (t) => {
  const win = fakeWindow()
  const throttle = create({ getWindow: () => win })
  throttle.setCall(true)
  win.visible = false
  throttle.setCall(false)
  t.is(win.throttling, false, 'keep.js turns it on when the window shows')
})

test('no window, or one gone: the call is still known', (t) => {
  let win = null
  const throttle = create({ getWindow: () => win })
  throttle.setCall(true)
  t.is(throttle.inCall(), true)
  win = fakeWindow()
  win.destroyed = true
  throttle.setCall(false)
  t.is(win.throttling, true, 'nothing done to a destroyed window')
  t.is(throttle.inCall(), false)
})

test('the window is told when it is minimized or hidden, and when it is back', (t) => {
  const win = fakeWindow()
  create({ getWindow: () => win }).watch(win)
  win.minimized = true
  win.emit('minimize')
  win.minimized = false
  win.emit('restore')
  win.visible = false
  win.emit('hide')
  win.visible = true
  win.emit('show')
  win.load()
  t.alike(
    win.sent.map(({ channel, message }) => [channel, message.type, message.away]),
    [
      ['app:command', 'window-sight', true],
      ['app:command', 'window-sight', false],
      ['app:command', 'window-sight', true],
      ['app:command', 'window-sight', false],
      ['app:command', 'window-sight', false]
    ]
  )
  win.destroyed = true
  win.emit('minimize')
  t.is(win.sent.length, 5, 'a window gone is told nothing')
})

test('init hears the call from Capy’s own window only', (t) => {
  const win = fakeWindow()
  const listeners = {}
  const ipc = { on: (channel, fn) => (listeners[channel] = fn) }
  const own = { own: true }
  const throttle = init({ getWindow: () => win, ipc, fromApp: (evt) => evt === own })
  const facts = listeners['app:auto-update-facts']
  facts({}, { call: true })
  t.is(throttle.inCall(), false, 'another page is not heard')
  facts(own, null)
  facts(own, 'call')
  t.is(throttle.inCall(), false, 'no facts')
  facts(own, { call: 1, ringing: true })
  t.is(throttle.inCall(), true)
  t.is(win.throttling, false)
  facts(own, { call: false })
  t.is(throttle.inCall(), false)
})
