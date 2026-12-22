const test = require('brittle')
const { create, init, NAME } = require('../electron/float')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)

function fakeWindow({ focused = false } = {}) {
  const handlers = new Map()
  const win = {
    focused,
    visible: false,
    destroyed: false,
    calls: [],
    handlers,
    on: (name, fn) => handlers.set(name, fn),
    minimized: false,
    isFocused: () => win.focused,
    isMinimized: () => win.minimized,
    restore: () => win.calls.push('restore'),
    close: () => win.calls.push('close'),
    isVisible: () => win.visible,
    isDestroyed: () => win.destroyed,
    getBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
    show: () => win.calls.push('show'),
    focus: () => win.calls.push('focus'),
    showInactive: () => {
      win.visible = true
      win.calls.push('showInactive')
    },
    hide: () => {
      win.visible = false
      win.calls.push('hide')
    },
    setAlwaysOnTop: (...args) => win.calls.push(['top', ...args]),
    setVisibleOnAllWorkspaces: (on, options) => win.calls.push(['workspaces', on, options]),
    setPosition: (x, y) => win.calls.push(['at', x, y]),
    setContentProtection: (on) => win.calls.push(['protect', on])
  }
  win.webContents = {
    setWindowOpenHandler: (fn) => (win.opens = fn),
    on: (name, fn) => handlers.set('contents:' + name, fn)
  }
  return win
}

const tick = () => new Promise((resolve) => setImmediate(resolve))
const screen = {
  getDisplayMatching: () => ({ workArea: { x: 0, y: 25, width: 1440, height: 875 } })
}

test('the call floats over other apps and goes away when Capy is in front', async (t) => {
  const main = fakeWindow({ focused: true })
  const mini = fakeWindow()
  let focused = main
  const app = { on: (name, fn) => (app[name] = fn) }
  const floating = create({ screen, focused: () => focused, app })
  floating.watch(main)

  t.is(main.opens({ url: 'https://example.com', frameName: NAME }).action, 'deny')
  t.is(main.opens({ url: 'about:blank', frameName: 'other' }).action, 'deny')
  const allowed = main.opens({ url: 'about:blank', frameName: NAME })
  t.is(allowed.action, 'allow')
  t.is(allowed.overrideBrowserWindowOptions.alwaysOnTop, true)
  t.is(allowed.overrideBrowserWindowOptions.show, false, 'it opens hidden')

  main.handlers.get('contents:did-create-window')(mini)
  t.ok(
    mini.calls.some((call) => call[0] === 'protect' && call[1] === true),
    'out of screen shares'
  )
  t.alike(mini.calls.filter((call) => call[0] !== 'protect').slice(0, 3), [
    ['top', true, 'floating'],
    ['workspaces', true, { visibleOnFullScreen: true, skipTransformProcessType: true }],
    ['at', 1100, 680]
  ])
  t.absent(mini.visible, 'Capy is in front: nothing floats')

  focused = null
  app['browser-window-blur']()
  await tick()
  t.ok(mini.visible, 'another app in front: the call floats')
  focused = mini
  app['browser-window-blur']()
  await tick()
  t.is(mini.calls.filter((call) => call === 'showInactive').length, 1, 'shown once')
  main.handlers.get('focus')()
  t.absent(mini.visible, 'back in Capy: it goes away')

  focused = null
  main.minimized = true
  main.handlers.get('minimize')()
  await tick()
  t.ok(mini.visible, 'minimized: it floats')
  main.minimized = false
  main.handlers.get('show')()
  t.absent(mini.visible, 'Capy shown again, even without focus: it goes away')
  mini.handlers.get('closed')()
  t.is(
    main.opens({ url: 'about:blank', frameName: NAME }).action,
    'allow',
    'closed: a new one may open'
  )
  const next = fakeWindow()
  main.handlers.get('contents:did-create-window')(next)
  const third = fakeWindow()
  main.handlers.get('contents:did-create-window')(third)
  t.ok(next.calls.includes('close'), 'a new one replaces the one before')
  main.handlers.get('contents:did-start-loading')()
  t.ok(third.calls.includes('close'), 'the page reloads: its call window closes with it')
  for (const name of ['contents:render-process-gone', 'closed']) {
    const one = fakeWindow()
    main.handlers.get('contents:did-create-window')(one)
    main.handlers.get(name)()
    t.ok(one.calls.includes('close'), name + ': it closes too')
  }
  t.is(main.opens({ url: 'about:blank', frameName: NAME }).action, 'allow')
})

test('back to the call brings the window in front, only for the app', (t) => {
  const main = fakeWindow()
  const listeners = new Map()
  const ipc = { on: (name, fn) => listeners.set(name, fn) }
  let own = true
  const app = { on() {} }
  init({ getWindow: () => main, ipc, screen, focused: () => null, app, fromApp: () => own })
  listeners.get('app:float-back')({})
  t.alike(main.calls, ['show', 'focus'])
  main.minimized = true
  listeners.get('app:float-back')({})
  t.alike(main.calls.slice(2), ['restore', 'show', 'focus'], 'a minimized window comes back')
  own = false
  listeners.get('app:float-back')({})
  t.is(main.calls.length, 5, 'not for anything else')
})

test(
  'the call window shows who talks, with mute, camera, back and leave',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js')
    const { FakeElement } = require('./helpers/fake-dom.js')
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    t.teardown(() => {
      console.log = quiet
      app.close()
    })
    const opened = []
    window.open = (url, name) => {
      const html = new FakeElement('html')
      const head = new FakeElement('head')
      const body = new FakeElement('body')
      html.append(head, body)
      const child = {
        closed: false,
        close: () => (child.closed = true),
        document: {
          documentElement: html,
          head,
          body,
          activeElement: body,
          createElement: (tag) => new FakeElement(tag),
          querySelector: (selector) => html.querySelector(selector),
          querySelectorAll: (selector) => html.querySelectorAll(selector)
        }
      }
      opened.push({ url, name, child })
      return child
    }
    const sentOf = (type) =>
      app.ipc.sent
        .map(({ data }) => {
          try {
            return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
          } catch {
            return null
          }
        })
        .filter((message) => message?.type === type)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Team', invite: 'one', info: {} }] })
    app.frame({
      type: 'members',
      roomId: ROOM,
      members: [
        { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true },
        { key: BO, name: 'Bo', tag: 'bbbb', look: 2 }
      ]
    })
    await app.settle(20)
    const call = await app.load('js/views/call.js')
    call.open(ROOM)
    app.frame({
      type: 'call',
      roomId: ROOM,
      people: [
        { key: BO, ms: 4000, speaking: true },
        { key: ME, ms: 10, speaking: false, me: true }
      ],
      callId: 'c1',
      callMs: 4000,
      limit: 64
    })
    await app.settle(40)
    t.is(opened.length, 1, 'one call window')
    t.alike([opened[0].url, opened[0].name], ['about:blank', 'capy-call'])
    const doc = opened[0].child.document
    t.ok(doc.head.querySelectorAll('link').length > 0, 'with the styles it needs')
    t.is(doc.querySelector('.float__room').textContent, 'Team')
    t.is(doc.querySelector('.float__who').textContent, 'Bo', 'the one who talks')
    t.ok(doc.querySelector('.float__stage').classList.contains('is-speaking'))
    const labels = doc
      .querySelectorAll('.float__btn')
      .map((button) => button.getAttribute('aria-label'))
    t.alike(labels, [
      'Turn on microphone',
      'Turn on camera',
      'Back to the call in Team',
      'Leave call'
    ])

    const first = doc.querySelector('.float__btn')
    call.render()
    t.is(doc.querySelector('.float__btn'), first, 'nothing changed: nothing is drawn again')

    document.documentElement.setAttribute('dir', 'rtl')
    call.render()
    t.is(doc.documentElement.getAttribute('dir'), 'rtl', 'it follows the window right to left')
    document.documentElement.setAttribute('dir', 'ltr')

    const settings = await app.load('js/settings.js')
    settings.set('privacyScreen', true)
    call.render()
    t.ok(
      doc.querySelector('.float').classList.contains('is-private'),
      'the privacy screen hides it'
    )
    settings.set('privacyScreen', false)

    let backs = 0
    window.bridge.floatBack = () => backs++
    doc.querySelectorAll('.float__btn')[2].click()
    t.is(backs, 1, 'back to the call brings Capy in front')

    doc.querySelectorAll('.float__btn')[3].click()
    await app.settle(20)
    t.ok(opened[0].child.closed, 'leaving closes it')
    t.is(sentOf('leave-call').length, 1, 'and leaves the call')
  }
)
