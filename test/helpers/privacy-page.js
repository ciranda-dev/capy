// A stand-in page for renderer/js/privacy.js (the tests of test/privacy.js and the decoy's):
// an <html>, a settings store, a status, a toast, and the page's own events played by hand
const fs = require('fs')
const path = require('path')

const SOURCE = fs
  .readFileSync(path.join(__dirname, '..', '..', 'renderer', 'js', 'privacy.js'), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '')

function page(values = {}, observer = undefined) {
  const store = { ...values }
  const changes = new Map()
  const settings = {
    get: (key) => store[key],
    set: (key, value) => {
      store[key] = value
      for (const fn of changes.get('*') || []) fn(key, value)
    },
    onChange: (key, fn) => {
      if (!changes.has(key)) changes.set(key, new Set())
      changes.get(key).add(fn)
    }
  }

  const classes = new Set()
  const listeners = new Map()
  const document = {
    documentElement: {
      addEventListener() {},
      classList: {
        toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
        contains: (name) => classes.has(name)
      }
    },
    hidden: false,
    body: {
      nodeType: 1,
      matches: () => false,
      querySelectorAll: () => elements
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
    // the page's elements, found by the attribute that marks them (or all of them)
    querySelectorAll(selector) {
      const marks = [...selector.matchAll(/\[([a-z-]+)\]/g)].map((match) => match[1])
      return elements.filter((element) => marks.some((mark) => element.attributes.has(mark)))
    },
    getElementById: (id) => (id === 'privacy-live' ? live : null)
  }
  const elements = []
  const live = { textContent: '' }

  // the words' decoys (js/decoy.js) are tested on their own: here, what the page asks of them
  const calls = []
  const stub = {
    show: (node) => calls.push(['show', node]),
    hide: (node) => calls.push(['hide', node]),
    ours: (node) => node.ours === true,
    hidden: (node) => node.hiddenWords === true,
    rewrite: (node) => calls.push(['rewrite', node])
  }
  const status = { now: 'active' }
  const statusListeners = []
  const toasts = []
  const viewer = { open: false } // a picture open full size (ui/viewer.js)
  // the window minimized or hidden away, as main says (js/sight.js)
  const window_ = { away: false, listeners: [] }
  const sight = {
    hidden: () => document.hidden || window_.away,
    onChange: (fn) => window_.listeners.push(fn)
  }
  const api = new Function(
    'settings',
    'status',
    't',
    'toast',
    'document',
    'decoy',
    'MutationObserver',
    'closeViewer',
    'sight',
    SOURCE +
      '\nreturn { on, manual, reason, toggle, setSharing, onChange, reveal, light, apply, changed }'
  )(
    settings,
    {
      current: () => status,
      onChange: (fn) => statusListeners.push(fn)
    },
    (text) => text,
    (text) => toasts.push(text),
    document,
    stub,
    observer,
    (options) => {
      viewer.open = false
      viewer.refocus = options?.refocus
    },
    sight
  )

  return {
    api,
    store,
    toasts,
    status,
    viewer,
    lit: () => classes.has('privacy-on'),
    sayStatus(now) {
      status.now = now
      for (const fn of statusListeners) fn()
    },
    background(hidden) {
      document.hidden = hidden
      for (const fn of listeners.get('visibilitychange') || []) fn()
    },
    away(on) {
      window_.away = on
      for (const fn of window_.listeners) fn(on)
    },
    live,
    elements,
    calls,
    over(target, at = {}) {
      for (const fn of listeners.get('pointerover') || []) fn({ target, ...at })
    },
    key() {
      for (const fn of listeners.get('keydown') || []) fn({ key: 'Tab' })
    },
    slide(target, at) {
      for (const fn of listeners.get('pointermove') || []) fn({ target, ...at })
    },
    press(at = { clientX: 0, clientY: 0 }) {
      for (const fn of listeners.get('pointerdown') || []) fn({ type: 'pointerdown', ...at })
    },
    focus(target) {
      for (const fn of listeners.get('focusin') || []) fn({ target })
    },
    out(target, relatedTarget = null) {
      for (const fn of listeners.get('pointerout') || []) fn({ target, relatedTarget })
    },
    blur(target, relatedTarget = null) {
      for (const fn of listeners.get('focusout') || []) fn({ target, relatedTarget })
    }
  }
}

// An element on the page: the item the privacy screen shows, and what is in it
function element() {
  const named = new Set()
  const item = {
    classList: {
      add: (name) => named.add(name),
      remove: (name) => named.delete(name)
    },
    named,
    matches: () => false,
    closest: () => null,
    querySelectorAll: () => [],
    contains: (other) => other === item || (!!other && other.closest?.() === item)
  }
  return { item, closest: () => item }
}

// An element of the page, as the accessibility rules see it
function fake(kind, attributes = {}) {
  const map = new Map(Object.entries(attributes))
  return {
    nodeType: 1,
    attributes: map,
    matches: (selector) => selector.includes(kind),
    querySelectorAll: () => [],
    getAttribute: (name) => (map.has(name) ? map.get(name) : null),
    setAttribute: (name, value) => map.set(name, String(value)),
    removeAttribute: (name) => map.delete(name),
    hasAttribute: (name) => map.has(name)
  }
}

// A page's observer, by hand: the test hands it the batch of records a page write made
function watcher() {
  const watchers = []
  class Observer {
    constructor(fn) {
      this.fn = fn
      watchers.push(this)
    }

    observe() {}
    disconnect() {}
  }
  return { Observer, watchers }
}

// A row of a list that can be shown, as the mention list's (it is its own item)
function row() {
  const { item } = element()
  item.closest = () => item
  item.isConnected = true
  return item
}

module.exports = { page, element, fake, watcher, row }
