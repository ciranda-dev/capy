const fs = require('fs')
const path = require('path')

const SOURCE = fs
  .readFileSync(path.join(__dirname, '..', '..', 'renderer', 'js', 'privacy.js'), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '')
const monotonic = typeof performance === 'undefined' ? require('bare-performance') : performance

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
    querySelectorAll(selector) {
      const marks = [...selector.matchAll(/\[([a-z-]+)\]/g)].map((match) => match[1])
      return elements.filter((element) => marks.some((mark) => element.attributes.has(mark)))
    },
    getElementById: (id) => (id === 'privacy-live' ? live : null)
  }
  const elements = []
  const live = { textContent: '' }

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
  const viewer = { open: false }
  const window_ = { away: false, listeners: [] }
  const sight = {
    hidden: () => document.hidden || window_.away,
    onChange: (fn) => window_.listeners.push(fn)
  }
  const clock = { now: () => monotonic.now() }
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
    'performance',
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
    sight,
    clock
  )

  return {
    api,
    clock,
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

function row() {
  const { item } = element()
  item.closest = () => item
  item.isConnected = true
  return item
}

module.exports = { page, element, fake, watcher, row }
