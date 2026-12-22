const test = require('brittle')
const { create, init, keycodeOf } = require('../electron/callkeys')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const ROOM = 'e'.repeat(64)
const KEYS = { AltRight: 3640, CtrlRight: 3613, MetaRight: 3676, Alt: 56, F13: 91 }

function fakeShortcuts(taken = []) {
  const held = new Map()
  return {
    held,
    register(accelerator, fn) {
      if (accelerator === 'Bad+') throw new Error('not an accelerator')
      if (taken.includes(accelerator) || held.has(accelerator)) return false
      held.set(accelerator, fn)
      return true
    },
    unregister: (accelerator) => held.delete(accelerator)
  }
}

function fakeHook() {
  const listeners = { keydown: new Set(), keyup: new Set() }
  const hook = {
    running: false,
    starts: 0,
    on: (type, fn) => listeners[type].add(fn),
    removeListener: (type, fn) => listeners[type].delete(fn),
    start() {
      hook.running = true
      hook.starts++
    },
    stop() {
      hook.running = false
    },
    press: (keycode, type) => {
      for (const fn of listeners[type]) fn({ keycode })
    },
    count: () => listeners.keydown.size + listeners.keyup.size
  }
  return hook
}

test('should hold the mute keys and the talk key only while in a call', (t) => {
  const shortcuts = fakeShortcuts()
  const hook = fakeHook()
  const sent = []
  const keys = create({ shortcuts, hook, keys: KEYS, send: (key) => sent.push(key) })

  t.alike(keys.set({ mute: 'Control+Shift+M', talk: 'MetaRight' }), { mute: 'on', talk: 'on' })
  t.ok(shortcuts.held.has('Control+Shift+M'), 'the mute keys are taken from every app')
  t.ok(hook.running, 'the talk key is listened for')
  shortcuts.held.get('Control+Shift+M')()
  t.alike(sent, [{ action: 'mute' }], 'the keys say mute')

  hook.press(KEYS.Alt, 'keydown')
  t.is(sent.length, 1, 'another key says nothing')
  hook.press(KEYS.MetaRight, 'keydown')
  hook.press(KEYS.MetaRight, 'keydown')
  hook.press(KEYS.MetaRight, 'keyup')
  t.alike(
    sent.slice(1),
    [
      { action: 'talk', down: true },
      { action: 'talk', down: false }
    ],
    'a held key talks once and stops when let go'
  )

  t.alike(keys.set({ mute: 'Control+Shift+M', talk: 'MetaRight' }), { mute: 'on', talk: 'on' })
  t.is(hook.starts, 1, 'the same keys again change nothing')

  hook.press(KEYS.MetaRight, 'keydown')
  t.alike(keys.set(null), { mute: 'off', talk: 'off' })
  t.is(shortcuts.held.size, 0, 'out of the call, the keys go back to the other apps')
  t.absent(hook.running, 'and nothing listens')
  t.is(hook.count(), 0)
  t.alike(sent.at(-1), { action: 'talk', down: false }, 'a key held as the call ends stops talking')
})

test('should say when the keys can’t be had', (t) => {
  const shortcuts = fakeShortcuts(['Control+Alt+Shift+M'])
  const hook = fakeHook()
  let trusted = false
  let opened = 0
  const keys = create({
    shortcuts,
    hook,
    keys: KEYS,
    trusted: () => trusted,
    openAccess: () => opened++,
    send() {}
  })

  t.alike(keys.set({ mute: 'Control+Alt+Shift+M', talk: 'F13' }), {
    mute: 'taken',
    talk: 'permission'
  })
  t.absent(hook.running, 'no hook without Accessibility')
  t.alike(keys.set({ mute: 'Bad+', talk: 'KeyA' }), { mute: 'taken', talk: 'off' }, 'no throw')
  t.alike(keys.set({ mute: '', talk: null }), { mute: 'off', talk: 'off' })

  t.absent(keys.free('Control+Alt+Shift+M'), 'keys another app has are not free')
  t.ok(keys.free('Control+Shift+K'))
  t.is(shortcuts.held.size, 0, 'and asking keeps nothing')

  t.absent(keys.access(false))
  t.is(opened, 0, 'only looking opens nothing')
  t.absent(keys.access(true))
  t.is(opened, 0, 'the first ask is the system’s own prompt')
  t.absent(keys.access(true))
  t.is(opened, 1, 'asking again opens System Settings')
  trusted = true
  t.alike(keys.set({ mute: null, talk: 'F13' }), { mute: 'off', talk: 'on' })

  const broken = create({
    shortcuts: fakeShortcuts(),
    hook: {
      ...fakeHook(),
      start() {
        throw new Error('no display')
      }
    },
    keys: KEYS,
    send() {}
  })
  t.alike(broken.set({ talk: 'MetaRight' }).talk, 'window', 'a hook that fails leaves the window')
  const none = create({ shortcuts: fakeShortcuts(), keys: KEYS, send() {} })
  t.alike(none.set({ talk: 'MetaRight' }).talk, 'window', 'and so does no hook')
})

test('should give the keys back when the window that took them goes', { skip: isBare }, (t) => {
  const handlers = new Map()
  const quits = []
  const shortcuts = fakeShortcuts()
  const electron = {
    globalShortcut: shortcuts,
    systemPreferences: { isTrustedAccessibilityClient: () => true },
    shell: { openExternal: () => Promise.resolve() },
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    app: { on: (name, fn) => quits.push(fn) }
  }
  // no native hook in a test: on a Linux runner with no display it fails as the process exits
  init({
    getWindow: () => null,
    electron,
    fromApp: (evt) => evt.own,
    platform: 'linux',
    uiohook: null
  })
  const page = () => {
    const on = new Map()
    return { on: (name, fn) => on.set(name, fn), fire: (name, ...args) => on.get(name)(...args) }
  }

  const stranger = page()
  t.is(handlers.get('call:keys')({ own: false, sender: stranger }, { mute: 'Control+M' }), null)
  t.is(shortcuts.held.size, 0, 'another page takes no keys')

  const keys = (sender) => handlers.get('call:keys')({ own: true, sender }, { mute: 'Control+M' })
  const window = page()
  t.is(keys(window).mute, 'on')
  window.fire('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  t.is(shortcuts.held.size, 0, 'a reload gives them back')
  keys(window)
  window.fire('render-process-gone')
  t.is(shortcuts.held.size, 0, 'and so does a crash')
  keys(window)
  window.fire('destroyed')
  t.is(shortcuts.held.size, 0, 'and a closed window')
  keys(window)
  for (const fn of quits) fn()
  t.is(shortcuts.held.size, 0, 'and quitting')
})

test('should name the talk keys the hook knows', (t) => {
  t.is(keycodeOf('MetaRight', KEYS), 3676)
  t.is(keycodeOf('AltRight', KEYS), null, 'Right Alt is AltGr, a typing key')
  t.is(keycodeOf('ControlRight', KEYS), 3613)
  t.is(keycodeOf('F13', KEYS), 91)
  t.is(keycodeOf('F25', KEYS), null)
  t.is(keycodeOf('KeyA', KEYS), null, 'never a key you type with')
  t.is(keycodeOf('AltLeft', KEYS), null, 'nor a left modifier, held while typing')
  t.is(keycodeOf('ShiftRight', KEYS), null, 'nor Shift, which types capitals')
})

async function bootRoom(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  const quietError = console.error
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  console.error = () => {}
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    console.error = quietError
    app.close()
  })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [{ key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true }]
  })
  await app.settle(20)
  return app
}

function sentOf(app, type) {
  return app.ipc.sent
    .map(({ data }) => {
      try {
        return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
      } catch {
        return null
      }
    })
    .filter((message) => message?.type === type)
}

function fakeMedia() {
  const asked = []
  navigator.mediaDevices.enumerateDevices = () => Promise.resolve([])
  navigator.mediaDevices.getUserMedia = (constraints) =>
    new Promise((resolve, reject) => {
      asked.push({
        video: !!constraints.video,
        fail: (name) => reject(Object.assign(new Error(name), { name }))
      })
    })
  return {
    cameras: () => asked.filter((ask) => ask.video),
    mics: () => asked.filter((ask) => !ask.video)
  }
}

test('should keep video out of an audio only call, both ways', { skip: isBare }, async (t) => {
  const app = await bootRoom(t)
  const media = fakeMedia()
  const events = await app.load('js/events.js')
  const settings = await app.load('js/settings.js')
  settings.set('audioOnly', true)

  events.emit('open-call', { roomId: ROOM, camera: true })
  await app.settle(10)
  t.is(media.cameras().length, 0, 'the lobby opens no camera')
  const box = document.querySelector('.lobby__audio input')
  t.ok(box.checked, 'and says audio only')
  media.mics().at(-1).fail('NotFoundError')
  await app.settle(5)
  document.querySelector('.lobby__join').click()
  await app.settle(20)
  t.is(sentOf(app, 'join-call').length, 1, 'in the call')
  t.alike(
    sentOf(app, 'call-view').at(-1),
    { type: 'call-view', roomId: ROOM, camera: [], screen: [] },
    'nobody sends this computer video'
  )
  t.ok(document.querySelector('.call__pill').textContent.includes('Audio only'))

  const camera = document.querySelector('.call__camera')
  t.is(camera.getAttribute('aria-disabled'), 'true')
  camera.click()
  await app.settle(5)
  t.is(media.cameras().length, 0, 'the camera stays off')

  document.querySelector('.call__overflow').click()
  await app.settle(5)
  document.querySelector('.call-more__audio').click()
  await app.settle(5)
  t.ok(settings.get('audioOnly'), 'the lobby keeps the choice for the next call')
  t.absent(document.querySelector('.call__pill').textContent.includes('Audio only'))
  t.alike(
    sentOf(app, 'call-view').at(-1),
    { type: 'call-view', roomId: ROOM, camera: null, screen: null },
    'video comes in again'
  )
  t.absent(document.querySelector('.call__camera').getAttribute('aria-disabled'))

  settings.set('pushToTalk', true)
  const press = (type) =>
    document.documentElement.dispatchEvent({ type: 'doc:' + type, code: 'MetaRight', key: 'Meta' })
  const mics = media.mics().length
  press('keydown')
  await app.settle(5)
  t.is(media.mics().length, mics + 1, 'holding the talk key opens the microphone')
  press('keyup')
  media.mics().at(-1).fail('NotFoundError')
  await app.settle(5)
  events.emit('leave-call')
  await app.settle(5)
  t.alike(app.uncaught, [], 'nothing thrown')
})

test('should name shortcuts the way this computer writes them', { skip: isBare }, async (t) => {
  const app = await bootRoom(t)
  const keys = await app.load('js/keys.js')
  const settings = await app.load('js/settings.js')
  t.is(keys.muteShortcut(), 'Control+Shift+M', 'a Mac mutes with ⌃⇧M out of the box')
  t.is(keys.talkKey(), 'MetaRight')
  t.alike(keys.shortcutNames('Control+Shift+M'), ['⌃', '⇧', 'M'])
  t.is(keys.talkName('MetaRight'), 'Right ⌘')
  t.is(keys.talkName('F13'), 'F13')
  const event = (code, mods = {}) => ({
    code,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...mods
  })
  t.is(keys.shortcutOf(event('KeyM', { ctrlKey: true, shiftKey: true })), 'Control+Shift+M')
  t.is(keys.shortcutOf(event('Digit2', { metaKey: true, altKey: true })), 'Alt+Command+2')
  t.is(keys.shortcutOf(event('KeyC', { metaKey: true })), null, 'never every app’s copy')
  t.is(keys.shortcutOf(event('KeyM', { altKey: true, shiftKey: true })), null, 'nor ⌥, which types')
  t.is(keys.shortcutOf(event('F9')), 'F9', 'a function key alone')
  t.is(keys.shortcutOf(event('KeyM', { shiftKey: true })), null, 'never a key you type with')
  t.is(keys.shortcutOf(event('ShiftLeft', { shiftKey: true })), null, 'nor a modifier alone')
  t.is(keys.talkKeyOf(event('ControlRight')), 'ControlRight')
  t.is(keys.talkKeyOf(event('Space')), null)
  t.is(keys.talkKeyOf(event('ShiftRight')), null, 'Shift types capitals')
  t.is(keys.talkKeyOf(event('ControlLeft')), null, 'a left modifier is held while typing')
  settings.set('muteShortcut', '')
  t.is(keys.muteShortcut(), '', 'turned off stays off')
})
