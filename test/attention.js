const test = require('brittle')
const { create, init } = require('../electron/attention')

// a call that rings while Capy's window isn't focused (minimized, behind others) asks the system
// for attention until the ring stops: the Dock bounces on macOS, the taskbar button flashes
// elsewhere; never under Do not disturb or Busy. Fakes stand in for Electron's window and Dock

function fakeWindow({ focused = false } = {}) {
  const win = {
    focused,
    destroyed: false,
    flashes: [],
    isDestroyed: () => win.destroyed,
    isFocused: () => win.focused,
    flashFrame: (flag) => win.flashes.push(flag)
  }
  return win
}

function fakeDock() {
  const dock = {
    next: 1,
    bounces: [],
    cancelled: [],
    bounce: (type) => {
      dock.bounces.push(type)
      return dock.next++
    },
    cancelBounce: (id) => dock.cancelled.push(id)
  }
  return dock
}

test('a ring in a window out of focus bounces the Dock until it stops (macOS)', (t) => {
  const win = fakeWindow()
  const dock = fakeDock()
  const attention = create({ getWindow: () => win, platform: 'darwin', dock })
  attention.setRinging(true)
  t.is(attention.isRinging(), true)
  t.alike(dock.bounces, ['critical'], 'bounces until Capy is in front or the ring stops')
  attention.setRinging(true)
  t.alike(dock.bounces, ['critical'], 'the same ring asks once')
  attention.setRinging(false)
  t.alike(dock.cancelled, [1], 'the ring stopped: so does the bounce')
  t.is(attention.isRinging(), false)
  attention.setRinging(false)
  t.alike(dock.cancelled, [1], 'nothing to stop twice')
  t.alike(win.flashes, [], 'a Mac flashes no taskbar button')
  attention.setRinging('yes')
  t.is(attention.isRinging(), false, 'only true is a ring')
})

test('a ring in a window out of focus flashes its taskbar button (Windows, Linux)', (t) => {
  for (const platform of ['win32', 'linux']) {
    const win = fakeWindow()
    const attention = create({ getWindow: () => win, platform })
    attention.setRinging(true)
    attention.setRinging(false)
    t.alike(win.flashes, [true, false], platform + ': flashes while it rings')
  }
  const win = fakeWindow()
  const attention = create({ getWindow: () => win, platform: 'win32' })
  attention.setRinging(true)
  win.destroyed = true
  attention.setRinging(false)
  t.alike(win.flashes, [true], 'a window gone is left alone')
})

test('the window in front, Do not disturb or Busy, or no window: nothing is asked', (t) => {
  const dock = fakeDock()
  const front = fakeWindow({ focused: true })
  const inFront = create({ getWindow: () => front, platform: 'darwin', dock })
  inFront.setRinging(true)
  inFront.setRinging(false)
  t.alike(dock.bounces, [], 'in front, the card is the ring')
  t.alike(dock.cancelled, [], 'and nothing to stop')

  const away = fakeWindow()
  const quiet = create({ getWindow: () => away, platform: 'darwin', dock, dnd: () => true })
  quiet.setRinging(true)
  t.alike(dock.bounces, [], 'Do not disturb (Busy turns it on): no bounce')
  const flash = create({ getWindow: () => away, platform: 'linux', dnd: () => true })
  flash.setRinging(true)
  t.alike(away.flashes, [], 'and no flash')

  const gone = fakeWindow()
  gone.destroyed = true
  const none = create({ getWindow: () => null, platform: 'darwin', dock })
  none.setRinging(true)
  t.alike(dock.bounces, ['critical'], 'a Mac with no window open still bounces its Dock')
  none.setRinging(false)
  const nothing = create({ getWindow: () => gone, platform: 'win32' })
  nothing.setRinging(true)
  nothing.setRinging(false)
  t.alike(gone.flashes, [], 'no window to flash elsewhere')
  const noDock = create({ getWindow: () => away, platform: 'darwin' })
  noDock.setRinging(true)
  noDock.setRinging(false)
  t.pass('no Dock: nothing to bounce')
})

test('init hears the ring from Capy’s own window only', (t) => {
  const win = fakeWindow()
  const dock = fakeDock()
  const listeners = {}
  const ipc = { on: (channel, fn) => (listeners[channel] = fn) }
  const own = { own: true }
  const attention = init({
    getWindow: () => win,
    dnd: () => false,
    ipc,
    app: { dock },
    fromApp: (evt) => evt === own
  })
  const ringing = listeners['app:ringing']
  ringing({}, true)
  t.is(attention.isRinging(), false, 'another page is not heard')
  ringing(own, 'true')
  t.is(attention.isRinging(), false, 'only true is a ring')
  ringing(own, true)
  t.is(attention.isRinging(), true)
  ringing(own, false)
  t.is(attention.isRinging(), false)
  const plain = init({ getWindow: () => win, dnd: () => false, ipc, app: {}, fromApp: () => true })
  listeners['app:ringing']({}, true)
  t.is(plain.isRinging(), true, 'an app with no Dock (Windows, Linux) hears it too')
})
