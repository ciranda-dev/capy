// A small DOM for running the renderer's real modules in Node (test/renderer-fuzz.js): enough of
// Node, Element, document and window for the views to build their trees, look things up by
// selector and listen, and nothing that draws. It is permissive on purpose (a canvas context, an
// observer or an animation does nothing) so what fails under it is the view's own code.
const { FakeNode, FakeText, FakeFragment, FakeElement, styleObject } = require('./fake-nodes.js')
const { datasetKey } = require('./fake-selectors.js')

const realTimers = { setTimeout, setInterval, clearTimeout, clearInterval }

function audioNode(context) {
  const param = {
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {}
  }
  return new Proxy(
    {
      context,
      connect: (next) => next,
      disconnect() {},
      start() {},
      stop() {},
      port: { postMessage() {} }
    },
    {
      get: (target, key) =>
        key in target ? target[key] : typeof key === 'string' ? param : undefined,
      set: (target, key, value) => {
        target[key] = value
        return true
      }
    }
  )
}

class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}

// A ResizeObserver that keeps what it watches, so a test can say an element's size changed
// (resize(element, width, height)): nothing measures here, so nothing is said by itself
const resizeObservers = new Set()
class FakeResizeObserver extends Observer {
  constructor(fn) {
    super()
    this.fn = fn
    this.targets = new Set()
    resizeObservers.add(this)
  }

  observe(target) {
    this.targets.add(target)
  }

  unobserve(target) {
    this.targets.delete(target)
  }

  disconnect() {
    this.targets.clear()
    resizeObservers.delete(this)
  }
}

function resize(target, width, height = 0) {
  const contentRect = { x: 0, y: 0, top: 0, left: 0, width, height, right: width, bottom: height }
  for (const observer of [...resizeObservers]) {
    if (!observer.targets.has(target)) continue
    try {
      observer.fn([{ target, contentRect }], observer)
    } catch (err) {
      process.emit('uncaughtException', err)
    }
  }
}

// Installs the DOM on globalThis; returns what the test reads back
function install({ lang = 'en' } = {}) {
  const html = new FakeElement('html')
  const head = new FakeElement('head')
  const body = new FakeElement('body')
  html.append(head, body)
  html.setAttribute('lang', lang)
  const ipc = { main: null, ai: null, sent: [], command: null }
  const document = {
    documentElement: html,
    head,
    body,
    activeElement: body,
    hidden: false,
    visibilityState: 'visible',
    readyState: 'complete',
    fonts: { ready: Promise.resolve(), check: () => true, load: () => Promise.resolve([]) },
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (ns, tag) => new FakeElement(tag, ns),
    createTextNode: (text) => new FakeText(String(text)),
    createDocumentFragment: () => new FakeFragment(),
    createComment: () => new FakeText(''),
    getElementById: (id) => html.querySelector('#' + id),
    querySelector: (selector) => html.querySelector(selector),
    querySelectorAll: (selector) => html.querySelectorAll(selector),
    getElementsByClassName: (name) => html.querySelectorAll('.' + name),
    addEventListener: (type, fn) => html.addEventListener('doc:' + type, fn),
    removeEventListener: (type, fn) => html.removeEventListener('doc:' + type, fn),
    dispatchEvent: (event) => html.dispatchEvent(event),
    hasFocus: () => true,
    getSelection: () => ({ removeAllRanges() {}, addRange() {}, toString: () => '' }),
    createRange: () => ({ selectNodeContents() {}, setStart() {}, setEnd() {}, collapse() {} }),
    elementFromPoint: () => null,
    elementsFromPoint: () => [],
    exitFullscreen: () => Promise.resolve(),
    fullscreenElement: null,
    execCommand: () => true
  }
  const storage = new Map()
  const bridge = new Proxy(
    {
      platform: 'darwin',
      arch: 'arm64',
      pkg: () => ({ name: 'capy', productName: 'Capy', version: '0.0.0', capy: {} }),
      versions: {},
      logIpc: false,
      startWorker: () => Promise.resolve(true),
      writeWorkerIPC: (worker, data) => {
        ipc.sent.push({ worker, data })
        return Promise.resolve(true)
      },
      onWorkerIPC: (worker, fn) => {
        if (worker === '/workers/main.js') ipc.main = fn
        else ipc.ai = fn
        return () => {}
      },
      onWorkerStdout: () => () => {},
      onWorkerStderr: () => () => {},
      onWorkerExit: () => () => {},
      // main's commands (the menu, notifications, the PIN reset): the test plays them
      onAppCommand: (fn) => {
        ipc.command = fn
        return () => {}
      },
      onAppClosing: () => () => {},
      onContextCommand: () => () => {},
      onMainError: () => () => {},
      mainErrors: () => Promise.resolve([]),
      pathForFile: () => '',
      screenSources: () => Promise.resolve([])
    },
    { get: (target, key) => (key in target ? target[key] : () => Promise.resolve(null)) }
  )
  const listeners = new FakeElement('window')
  const globals = {
    Node: FakeNode,
    Element: FakeElement,
    HTMLElement: FakeElement,
    SVGElement: FakeElement,
    HTMLInputElement: FakeElement,
    HTMLTextAreaElement: FakeElement,
    HTMLCanvasElement: FakeElement,
    HTMLVideoElement: FakeElement,
    HTMLImageElement: FakeElement,
    DocumentFragment: FakeFragment,
    Text: FakeText,
    document,
    bridge,
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
      clear: () => storage.clear()
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
    }),
    getComputedStyle: () => styleObject(),
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    requestIdleCallback: (fn) => setTimeout(() => fn({ timeRemaining: () => 10 }), 0),
    cancelIdleCallback: (id) => clearTimeout(id),
    ResizeObserver: FakeResizeObserver,
    IntersectionObserver: Observer,
    MutationObserver: Observer,
    CSS: { escape: (text) => String(text).replace(/["\\]/g, '\\$&'), supports: () => true },
    Image: class extends FakeElement {
      constructor() {
        super('img')
      }
    },
    Audio: class extends FakeElement {
      constructor() {
        super('audio')
      }
    },
    // Sound that goes nowhere: every node connects, every parameter takes values
    AudioContext: class {
      constructor() {
        this.state = 'running'
        this.currentTime = 0
        this.sampleRate = 48000
        this.destination = {}
        this.audioWorklet = { addModule: () => Promise.resolve() }
        const context = new Proxy(this, {
          get: (target, key) => {
            if (key in target) return target[key]
            if (typeof key !== 'string') return undefined
            if (key === 'resume' || key === 'suspend' || key === 'close') {
              return () => Promise.resolve()
            }
            return () => audioNode(context)
          }
        })
        return context
      }
    },
    devicePixelRatio: 2,
    innerWidth: 1280,
    innerHeight: 800,
    scrollTo() {},
    addEventListener: (type, fn) => listeners.addEventListener(type, fn),
    removeEventListener: (type, fn) => listeners.removeEventListener(type, fn),
    dispatchEvent: (event) => listeners.dispatchEvent(event), // the system's: languagechange…
    focus() {},
    open: () => null,
    print() {},
    location: { reload() {}, href: 'file:///index.html', search: '', hash: '' },
    history: { pushState() {}, replaceState() {}, back() {} }
  }
  for (const name of ['KeyboardEvent', 'MouseEvent', 'PointerEvent', 'FocusEvent', 'WheelEvent']) {
    globals[name] = class extends globalThis.Event {
      constructor(type, init = {}) {
        super(type, init)
        Object.assign(this, init)
      }
    }
  }
  // What was there before, put back by uninstall(): brittle runs every test file in one process
  const names = [...Object.keys(globals), 'window', 'navigator', 'setTimeout', 'setInterval']
  const before = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  )
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
  }
  Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true })
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      language: 'en-US',
      languages: ['en-US'],
      platform: 'MacIntel',
      userAgent: 'fake',
      onLine: true,
      clipboard: { writeText: () => Promise.resolve(), readText: () => Promise.resolve('') },
      mediaDevices: {
        enumerateDevices: () => Promise.resolve([]),
        getUserMedia: () => Promise.reject(new Error('no media in tests')),
        addEventListener() {},
        removeEventListener() {}
      },
      permissions: { query: () => Promise.resolve({ state: 'denied', addEventListener() {} }) }
    },
    configurable: true
  })
  // Timers the views start at load (a clock each minute…) must not hold the test's process open
  // and all of them stop when the DOM goes, before any can run on a window that isn't there
  const { setTimeout: st, setInterval: si } = globalThis
  const started = new Set()
  globalThis.setTimeout = (fn, ms, ...args) => {
    const timer = st(fn, ms, ...args)
    timer?.unref?.()
    started.add(timer)
    return timer
  }
  globalThis.setInterval = (fn, ms, ...args) => {
    const timer = si(fn, ms, ...args)
    timer?.unref?.()
    started.add(timer)
    return timer
  }
  const uninstall = () => {
    resizeObservers.clear()
    for (const timer of started) {
      realTimers.clearTimeout(timer)
      realTimers.clearInterval(timer)
    }
    started.clear()
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  }
  return { document, ipc, body, uninstall }
}

module.exports = { install, realTimers, resize, FakeElement, FakeNode, FakeText, parseInto }

// The app's own static markup (index.html's body) into `parent`: tags, quoted attributes, text
// and comments, with the void elements closed by themselves. Not a general HTML parser.
const VOID = new Set(['meta', 'link', 'img', 'br', 'hr', 'input', 'source', 'col', 'wbr'])
function parseInto(parent, html) {
  const re =
    /<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g
  const stack = [parent]
  for (const match of html.matchAll(re)) {
    const top = stack[stack.length - 1]
    if (match[1]) {
      const at = stack.map((node) => node.localName).lastIndexOf(match[1].toLowerCase())
      if (at > 0) stack.length = at
    } else if (match[2]) {
      const element = new FakeElement(match[2])
      for (const attr of match[3].matchAll(
        /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
      )) {
        const name = attr[1]
        const value = attr[2] ?? attr[3] ?? attr[4] ?? ''
        if (name === 'hidden') element.hidden = true
        else if (name.startsWith('data-')) {
          element.dataset[datasetKey(name)] = value
        } else element.setAttribute(name, value)
      }
      top.appendChild(element)
      if (!match[4] && !VOID.has(element.localName)) stack.push(element)
    } else if (match[5] && match[5].trim()) {
      top.appendChild(new FakeText(match[5]))
    }
  }
}
