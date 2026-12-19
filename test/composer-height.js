// The composer's field is one whole line, its text and placeholder centred in the pill, after a
// send, a clear, a room switch and a window resize (js/ui/grow.js). A room that opened while the
// composer wasn't on screen (behind the lock or Settings, in a room that muted you) must not
// measure the field's text as 0 high, which left the field 18px tall with the placeholder cut in
// half and low in the pill until a key was typed. The whole renderer, booted on the fake DOM
// (helpers/boot-app.js), with the room's textarea given the few rules of layout that matter here.
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = '7'.repeat(64)
const OTHER = '8'.repeat(64)
const ROW = 22 // px: a line of the field (16px, line-height 1.4)
const PAD = 18 // px: its padding, top and bottom
const ONE = PAD + ROW // the one row the CSS draws (rows="1")

const lines = (n, word = 'line') =>
  Array.from({ length: n }, (_, i) => word + ' ' + (i + 1)).join('\n')

// A storage as the window's sessionStorage, where the drafts are kept (drafts.js)
function memoryStorage() {
  const values = new Map()
  return {
    get length() {
      return values.size
    },
    key: (i) => [...values.keys()][i] ?? null,
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear()
  }
}

// What Chromium does with the room's textarea, as far as its height goes: no box while anything
// around it isn't shown (the main view, the chat pane, a hidden form), a line per `perLine`
// characters, a height that is its inline one (its padding at least: border-box) or else its one
// row, a scrollHeight that is its text's height or its box's, and a scroll that can't pass its end
function layOut(input, view) {
  const app = document.getElementById('app')
  const pane = document.getElementById('pane')
  const chat = document.getElementById('pane-chat')
  const shown = () => {
    if (app.dataset.view !== 'main' || pane.dataset.pane !== 'chat') return false
    if (chat.dataset.state !== 'room') return false
    for (let node = input; node && node.nodeType === 1; node = node.parentNode) {
      if (node.hidden) return false
    }
    return true
  }
  const perLine = () => Math.max(1, Math.floor(view.width / 8))
  const count = () =>
    input.value
      .split('\n')
      .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perLine())), 0)
  const box = () => {
    const set = parseFloat(input.style.height)
    return Number.isFinite(set) ? Math.max(PAD, set) : ONE
  }
  const content = () => PAD + ROW * count()
  let top = 0
  Object.defineProperties(input, {
    scrollHeight: {
      configurable: true,
      get: () => (shown() ? Math.max(content(), box()) : 0)
    },
    clientHeight: { configurable: true, get: () => (shown() ? box() : 0) },
    scrollTop: {
      configurable: true,
      get: () => (shown() ? Math.min(top, Math.max(0, content() - box())) : top),
      set: (value) => {
        top = Math.max(0, Number(value) || 0)
      }
    }
  })
  return { shown, box, content }
}

async function start(t, { before } = {}) {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const dom = require('./helpers/fake-dom.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const store = memoryStorage()
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: store,
    configurable: true,
    writable: true
  })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  const q = (selector) => document.querySelector(selector)
  const form = q('#pane-chat form.composer:not(.composer--thread)')
  const input = form.querySelector('.composer__input')
  const write = form.querySelector('.composer__write')
  const view = { width: 1000 }
  const model = layOut(input, view)
  if (before) await before({ app, store })
  app.frame({
    type: 'rooms',
    rooms: [
      { id: ROOM, name: 'Team', invite: 'i'.repeat(106), info: { at: 2 } },
      { id: OTHER, name: 'Planning', invite: 'j'.repeat(106), info: { at: 1 } }
    ]
  })
  for (const id of [ROOM, OTHER]) {
    app.frame({
      type: 'members',
      roomId: id,
      members: [
        { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true, online: true },
        { key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: true }
      ]
    })
  }
  await app.settle(40)
  const events = await app.load('js/events.js')
  const type = (value, inputType = 'insertText') => {
    input.value = value
    const event = new window.Event('input')
    event.inputType = inputType
    input.dispatchEvent(event)
  }
  const send = () => form.dispatchEvent(new window.Event('submit', { cancelable: true }))
  // The browser's ResizeObserver: the field's box has this width now (after a frame)
  const resized = async (width) => {
    view.width = width
    dom.resize(write, width)
    await app.settle(10)
  }
  const sent = () =>
    app.ipc.sent
      .map(({ data }) => {
        try {
          return JSON.parse(Buffer.from(data).toString())
        } catch {
          return null
        }
      })
      .filter((message) => message?.type === 'add-message')
  // One whole line: one row high, all of its text in view and unscrolled, centred in the pill
  const whole = (message) => {
    t.ok(model.shown(), message + ': on screen')
    t.is(model.box(), ONE, message + ': one row high')
    t.ok(model.box() >= model.content(), message + ': its text whole')
    t.is(input.scrollTop, 0, message + ': not scrolled')
    t.absent(form.classList.contains('composer--tall'), message + ': centred in the pill')
    t.absent(form.classList.contains('composer--code'), message + ': in the room’s own font')
  }
  return {
    app,
    q,
    form,
    input,
    write,
    view,
    model,
    store,
    events,
    type,
    send,
    sent,
    resized,
    whole
  }
}

test(
  'the composer: one whole line after a multi-line paste, a code block and a clear are sent or cleared',
  { skip: isBare },
  async (t) => {
    const c = await start(t)
    const { input, form, model } = c
    t.is(input.placeholder, 'Message Team', 'the open room’s placeholder')
    c.whole('the empty field')

    // A long multi-line paste, scrolled to its end, then sent
    c.type(lines(12), 'insertFromPaste')
    t.is(model.box(), 160, 'the paste grows the field to its most')
    t.ok(form.classList.contains('composer--tall'))
    input.scrollTop = 10000
    t.ok(input.scrollTop > 0, 'scrolled to its end')
    c.send()
    await c.app.settle(10)
    t.is(c.sent().at(-1)?.text, lines(12), 'it went')
    t.is(input.value, '')
    c.whole('after the paste was sent')

    // A code block: the draft in mono, on its band, twice as high at most; then sent
    c.type('```js\n' + lines(20, 'const a =') + '\n```')
    t.ok(form.classList.contains('composer--code'), 'a draft with a block')
    t.is(model.box(), 320, 'a block grows to twice the height')
    input.scrollTop = 10000
    c.send()
    await c.app.settle(10)
    t.ok(c.sent().at(-1)?.text.startsWith('```js'), 'it went')
    c.whole('after the code block was sent')

    // Written and cleared by hand
    c.type(lines(5))
    t.ok(form.classList.contains('composer--tall'))
    c.type('', 'deleteContentBackward')
    c.whole('after a clear')
  }
)

test('the composer: a room switch mid-draft', { skip: isBare }, async (t) => {
  const c = await start(t)
  const { input, form, model, events } = c
  c.type(lines(4))
  t.is(model.box(), PAD + 4 * ROW, 'Team’s draft, four lines high')
  t.ok(form.classList.contains('composer--tall'))
  input.scrollTop = 30

  events.emit('open-room', { roomId: OTHER })
  await c.app.settle(20)
  t.is(input.placeholder, 'Message Planning', 'the other room')
  t.is(input.value, '', 'with its own (empty) draft')
  c.whole('the room switched to')

  events.emit('open-room', { roomId: ROOM })
  await c.app.settle(20)
  t.is(input.value, lines(4), 'Team’s draft comes back')
  t.is(model.box(), PAD + 4 * ROW, 'at its own height, whole')
  t.ok(form.classList.contains('composer--tall'))
})

// The window is on Settings when the rooms come: the first one opens behind it (chat.js), as it
// does behind the lock screen and the splash
const behindSettings =
  (draft = '') =>
  async ({ app, store }) => {
    const router = await app.load('js/router.js')
    router.go('settings')
    if (draft) store.setItem('capy:draft:' + ROOM, draft) // Team's draft, kept by the window
  }

test(
  'the composer: a room opened behind Settings shows its field whole',
  { skip: isBare },
  async (t) => {
    const c = await start(t, { before: behindSettings() })
    const { input, model } = c
    const router = await c.app.load('js/router.js')
    t.is(router.currentView(), 'settings', 'still on Settings')
    t.absent(model.shown(), 'the composer is not on screen')
    t.is(input.placeholder, 'Message Team', 'the room got ready behind it')
    t.not(input.style.height, '0px', 'no height read from a field off screen')

    router.go('main')
    await c.app.settle(10)
    c.whole('back from Settings, at once') // 18px high, the placeholder cut in half
    await c.resized(1000) // and once the browser says its box has a width again
    c.whole('back from Settings, measured again')
  }
)

test(
  'the composer: a draft opened behind Settings, and a room that muted you',
  { skip: isBare },
  async (t) => {
    const c = await start(t, { before: behindSettings(lines(3)) })
    const { input, form, model, events } = c
    const router = await c.app.load('js/router.js')
    t.is(input.value, lines(3), 'Team’s draft, in the composer behind Settings')
    t.not(input.style.height, '0px', 'no height read off screen')

    router.go('main')
    await c.app.settle(10)
    t.is(model.box(), ONE, 'its one row at once, never less')
    await c.resized(1000)
    t.is(model.box(), PAD + 3 * ROW, 'its three lines, whole, once its box has a width')
    t.ok(form.classList.contains('composer--tall'))
    c.type('')
    c.whole('cleared')

    // Muted in Team: its composer is hidden as the room opens, and comes back when unmuted
    const list = (muted) => ({
      type: 'rooms',
      rooms: [
        { id: ROOM, name: 'Team', invite: 'i'.repeat(106), info: { at: 2 }, muted },
        { id: OTHER, name: 'Planning', invite: 'j'.repeat(106), info: { at: 1 } }
      ]
    })
    events.emit('open-room', { roomId: OTHER })
    await c.app.settle(20)
    c.app.frame(list(true))
    await c.app.settle(10)
    t.absent(form.hidden, 'Planning has its composer')
    events.emit('open-room', { roomId: ROOM })
    await c.app.settle(20)
    t.ok(form.hidden, 'no composer in a room that muted you')
    t.is(input.placeholder, 'Message Team')
    t.not(input.style.height, '0px', 'nothing read off screen')
    c.app.frame(list(false))
    await c.app.settle(10)
    t.absent(form.hidden, 'unmuted, the composer is back')
    c.whole('unmuted, at once')
    await c.resized(1000)
    c.whole('unmuted, measured again')
  }
)

test('the composer: a window resize', { skip: isBare }, async (t) => {
  const c = await start(t)
  const { input, form, model } = c
  const long = 'word '.repeat(20).trim() // 99 characters: one line at 1000px, two at 600
  c.type(long)
  t.is(model.box(), ONE, 'one line in a wide window')

  await c.resized(600)
  t.is(model.box(), PAD + 2 * ROW, 'two lines once the window is narrower')
  t.ok(form.classList.contains('composer--tall'))
  t.ok(model.box() >= model.content(), 'whole')

  await c.resized(1000)
  t.is(model.box(), ONE, 'one line again once it is wide')
  t.absent(form.classList.contains('composer--tall'))

  c.type('')
  await c.resized(420)
  c.whole('empty, in a narrow window')
  await c.resized(1000)
  c.whole('empty, in a wide one')
  t.is(input.placeholder, 'Message Team')
})

test(
  'ui/grow.js: a field off screen keeps its row, and is measured again',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js')
    const dom = require('./helpers/fake-dom.js')
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    t.teardown(() => {
      console.log = quiet
      app.close()
    })
    const { fit, watch } = await app.load('js/ui/grow.js')
    const field = document.createElement('textarea')
    let high = 0
    Object.defineProperty(field, 'scrollHeight', { configurable: true, get: () => high })
    field.style.height = '84px'
    t.is(fit(field, 160), 0, 'off screen: nothing to read')
    t.is(field.style.height, '', 'its one row, never 0px')
    high = 84
    t.is(fit(field, 160), 84)
    t.is(field.style.height, '84px')
    high = 400
    t.is(fit(field, 160), 400, 'the text’s height')
    t.is(field.style.height, '160px', 'up to its most')

    const box = document.createElement('div')
    const loaded = new Set()
    document.fonts.addEventListener = (type, fn) => type === 'loadingdone' && loaded.add(fn)
    document.fonts.removeEventListener = (type, fn) => loaded.delete(fn)
    let runs = 0
    const stop = watch(box, () => runs++)
    dom.resize(box, 600)
    dom.resize(box, 600)
    await app.settle(10)
    t.is(runs, 1, 'once for a new width, in the next frame')
    dom.resize(box, 600, 80)
    await app.settle(10)
    t.is(runs, 1, 'not for a height (its own, as it grows)')
    dom.resize(box, 0)
    await app.settle(10)
    t.is(runs, 1, 'not off screen')
    dom.resize(box, 600)
    await app.settle(10)
    t.is(runs, 2, 'again as it comes back on screen')
    for (const fn of loaded) fn()
    await app.settle(10)
    t.is(runs, 3, 'and once a font has loaded')
    stop()
    t.is(loaded.size, 0, 'stopped, it hears no font')
    dom.resize(box, 300)
    await app.settle(10)
    t.is(runs, 3, 'nor a width')
  }
)
