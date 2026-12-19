const test = require('brittle')
const fs = require('fs')
const path = require('path')

// Capy's select: the button that opens a list of Capy's own, the list itself and the keys of the
// ARIA listbox pattern. The renderer's module is an ES module, so it is read and evaluated here (as
// test/stickers.js does with the sticker packs) with a small DOM stand-in: the element, the
// document and the window the module touches.

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'ui', 'select.js')
const SOURCE = fs.readFileSync(FILE, 'utf8')
const BODY = SOURCE.replace(/^import .*$/gm, '').replace(/^export /gm, '')

class El {
  constructor(tag, doc) {
    this.tagName = String(tag).toUpperCase()
    this.doc = doc
    this.childNodes = []
    this.parentNode = null
    this.attributes = {}
    this.dataset = {}
    this.style = {}
    this.listeners = {}
    this.text = ''
    this.disabled = false
    this.rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }
    const element = this
    this.classes = new Set()
    this.classList = {
      add: (...names) => names.forEach((name) => element.classes.add(name)),
      remove: (...names) => names.forEach((name) => element.classes.delete(name)),
      contains: (name) => element.classes.has(name),
      toggle: (name, on) => {
        const next = on === undefined ? !element.classes.has(name) : Boolean(on)
        if (next) element.classes.add(name)
        else element.classes.delete(name)
        return next
      }
    }
  }

  get className() {
    return [...this.classes].join(' ')
  }

  set className(value) {
    this.classes = new Set(String(value).split(/\s+/).filter(Boolean))
  }

  get children() {
    return this.childNodes
  }

  get textContent() {
    if (!this.childNodes.length) return this.text
    return this.childNodes.map((child) => child.textContent).join('')
  }

  set textContent(value) {
    this.childNodes = []
    this.text = String(value ?? '')
  }

  // On the page: up to the body
  get isConnected() {
    let at = this
    while (at.parentNode) at = at.parentNode
    return at.tagName === 'BODY'
  }

  get offsetHeight() {
    return this.classes.has('capy-select__list') ? 200 : 40
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value)
  }

  getAttribute(name) {
    return name in this.attributes ? this.attributes[name] : null
  }

  removeAttribute(name) {
    delete this.attributes[name]
  }

  append(...children) {
    this.text = ''
    for (const child of children) {
      child.parentNode = this
      this.childNodes.push(child)
    }
  }

  replaceChildren(...children) {
    this.childNodes = []
    this.append(...children)
  }

  remove() {
    const parent = this.parentNode
    if (!parent) return
    parent.childNodes = parent.childNodes.filter((child) => child !== this)
    this.parentNode = null
  }

  contains(node) {
    let at = node
    while (at) {
      if (at === this) return true
      at = at.parentNode
    }
    return false
  }

  focus() {
    this.doc.activeElement = this
  }

  getBoundingClientRect() {
    return this.rect
  }

  scrollIntoView() {}

  addEventListener(type, fn) {
    if (!this.listeners[type]) this.listeners[type] = []
    this.listeners[type].push(fn)
  }

  removeEventListener(type, fn) {
    this.listeners[type] = (this.listeners[type] || []).filter((other) => other !== fn)
  }

  dispatchEvent(event) {
    event.target = this
    for (const fn of this.listeners[event.type] || []) fn(event)
    return !event.defaultPrevented
  }
}

function makeEvent(type, init = {}) {
  return {
    type,
    key: init.key,
    target: null,
    defaultPrevented: false,
    stopped: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    stopPropagation() {
      this.stopped = true
    }
  }
}

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type
    this.bubbles = Boolean(init.bubbles)
  }
}

function page() {
  const doc = {
    listeners: {},
    activeElement: null,
    createElement(tag) {
      return new El(tag, doc)
    },
    addEventListener(type, fn) {
      if (!doc.listeners[type]) doc.listeners[type] = []
      doc.listeners[type].push(fn)
    },
    removeEventListener(type, fn) {
      doc.listeners[type] = (doc.listeners[type] || []).filter((other) => other !== fn)
    }
  }
  doc.body = doc.createElement('body')
  const win = {
    innerWidth: 1200,
    innerHeight: 800,
    listeners: {},
    addEventListener(type, fn) {
      if (!win.listeners[type]) win.listeners[type] = []
      win.listeners[type].push(fn)
    },
    removeEventListener(type, fn) {
      win.listeners[type] = (win.listeners[type] || []).filter((other) => other !== fn)
    }
  }
  const icon = (name) => {
    const element = doc.createElement('svg')
    element.className = 'icon'
    element.dataset.name = name
    return element
  }
  const factory = new Function('document', 'window', 'Event', 'icon', `${BODY}\nreturn { select }`)
  const make = factory(doc, win, FakeEvent, icon).select
  // Every box is on the page, as a view puts it
  const select = (...args) => {
    const button = make(...args)
    doc.body.append(button)
    return button
  }
  return { doc, win, select }
}

// The button, where it sits on the screen, and the list's rows
function opened(p, button) {
  const list = p.doc.body.children.find((child) => child.classList.contains('capy-select__list'))
  return list
}

function rows(list) {
  return list ? list.children : []
}

// The option the keyboard is on, by its place in the list
function active(p, button) {
  const list = opened(p, button)
  const id = button.getAttribute('aria-activedescendant')
  if (!list || !id) return -1
  return rows(list).findIndex((row) => row.id === id)
}

// The check beside the picked one
function ticked(row) {
  const check = row.children.find((child) => child.classList.contains('capy-select__check'))
  return Boolean(check && check.children.length)
}

function press(p, button, key) {
  const event = makeEvent('keydown', { key })
  event.target = button
  // The window's own keys come first (the capture phase), then the button's
  for (const fn of p.win.listeners.keydown || []) fn(event)
  if (!event.stopped) for (const fn of button.listeners.keydown || []) fn(event)
  return event
}

function click(button) {
  button.dispatchEvent(makeEvent('click'))
}

function place(button, box) {
  button.rect = {
    left: box.left ?? 0,
    top: box.top ?? 0,
    right: (box.left ?? 0) + (box.width ?? 200),
    bottom: (box.top ?? 0) + (box.height ?? 40),
    width: box.width ?? 200,
    height: box.height ?? 40
  }
}

test('select: the closed box is a select, with the picked one in it', (t) => {
  const p = page()
  const button = p.select({
    label: 'The language I speak',
    options: [
      { value: 'auto', label: 'Detect automatically' },
      { value: 'en', label: 'English' },
      { value: 'pt', label: 'Português' }
    ],
    value: 'pt'
  })
  t.is(button.getAttribute('role'), 'combobox', 'a combobox (a select to a screen reader)')
  t.is(button.getAttribute('aria-haspopup'), 'listbox')
  t.is(button.getAttribute('aria-expanded'), 'false', 'closed')
  t.is(button.getAttribute('aria-label'), 'The language I speak')
  t.is(button.value, 'pt', 'the value is the picked one')
  t.alike(
    button.options.map((option) => option.value),
    ['auto', 'en', 'pt'],
    'the options'
  )
  t.is(button.textContent, 'Português', 'and the box says it')
})

test('select: the list opens under the box, with the picked one ticked', (t) => {
  const p = page()
  const button = p.select({
    label: 'Camera',
    options: [
      { value: 'a', label: 'FaceTime HD' },
      { value: 'b', label: 'iPhone' }
    ],
    value: 'b'
  })
  place(button, { left: 100, top: 100, width: 300, height: 40 })
  click(button)
  const list = opened(p, button)
  t.ok(list, 'the list is open')
  t.is(list.getAttribute('role'), 'listbox')
  t.is(list.getAttribute('aria-label'), 'Camera')
  t.is(button.getAttribute('aria-expanded'), 'true', 'the button says it is open')
  t.is(button.getAttribute('aria-controls'), list.id, 'the button points at the list')
  t.is(rows(list).length, 2, 'one row per option')
  t.is(rows(list)[1].getAttribute('aria-selected'), 'true', 'the picked one')
  t.is(rows(list)[0].getAttribute('aria-selected'), 'false')
  t.ok(rows(list)[1].textContent.includes('iPhone'), 'the row says what it is')
  t.ok(ticked(rows(list)[1]), 'the picked one has the check')
  t.absent(ticked(rows(list)[0]), 'the other one has not')
  t.is(list.style.left, '100px', 'under the box')
  t.is(list.style.top, '146px', 'and under it')
})

test('select: the arrows, Home and End move through the list', (t) => {
  const p = page()
  const button = p.select({
    label: 'Length',
    options: [
      { value: '15', label: '15 min' },
      { value: '30', label: '30 min' },
      { value: '60', label: '1 h' }
    ],
    value: '15'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  click(button)
  t.is(active(p, button), 0, 'the picked one is on')
  press(p, button, 'ArrowDown')
  t.is(active(p, button), 1, 'the arrow goes down')
  press(p, button, 'ArrowUp')
  t.is(active(p, button), 0, 'and up')
  press(p, button, 'End')
  t.is(active(p, button), 2, 'End is the last one')
  press(p, button, 'Home')
  t.is(active(p, button), 0, 'Home is the first one')
  t.is(button.value, '15', 'nothing is picked until it is')
})

test("select: Enter picks, and the value and change stay a select's", (t) => {
  const p = page()
  const button = p.select({
    label: 'Length',
    options: [
      { value: '15', label: '15 min' },
      { value: '30', label: '30 min' }
    ],
    value: '15'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  const changes = []
  button.addEventListener('change', (event) => changes.push(event))
  click(button)
  press(p, button, 'ArrowDown')
  press(p, button, 'Enter')
  t.is(button.value, '30', 'the value is the picked one')
  t.is(changes.length, 1, 'and it changed')
  t.is(changes[0].type, 'change')
  t.is(button.textContent, '30 min', 'the box says it')
  t.is(opened(p, button), undefined, 'the list is closed')
  t.is(p.doc.activeElement, button, 'the focus is back on the button')
  // The same one again changes nothing
  click(button)
  press(p, button, 'Enter')
  t.is(changes.length, 1, 'picking the same one fires no change')
})

test('select: Escape closes the list and keeps the value', (t) => {
  const p = page()
  const button = p.select({
    label: 'Length',
    options: [
      { value: '15', label: '15 min' },
      { value: '30', label: '30 min' }
    ],
    value: '15'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  click(button)
  press(p, button, 'ArrowDown')
  const event = press(p, button, 'Escape')
  t.is(opened(p, button), undefined, 'the list is closed')
  t.is(button.value, '15', 'the value is the one before')
  t.is(button.getAttribute('aria-expanded'), 'false')
  t.is(p.doc.activeElement, button, 'the focus is back on the button')
  t.ok(event.defaultPrevented, 'and the key is its own')
})

test('select: the letters jump to the option that starts with them', (t) => {
  const p = page()
  const button = p.select({
    label: 'Room',
    options: [
      { value: 'a', label: 'Alpha' },
      { value: 'b', label: 'Beta' },
      { value: 'c', label: 'Gamma' }
    ],
    value: 'a'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  press(p, button, 'g')
  t.ok(opened(p, button), 'the list opens on the first letter')
  t.is(active(p, button), 2, 'and it is on Gamma')
  press(p, button, 'Escape')
  press(p, button, 'b')
  t.is(active(p, button), 1, 'Beta')
})

test('select: the list opens upward when there is no room below', (t) => {
  const p = page()
  const button = p.select({
    label: 'Length',
    options: [{ value: '15', label: '15 min' }],
    value: '15'
  })
  place(button, { left: 0, top: 700, width: 200, height: 40 })
  click(button)
  const list = opened(p, button)
  t.is(list.style.top, '494px', 'over the box, not under it')
  t.is(list.style.left, '8px', 'and inside the window')
})

test('select: a click elsewhere closes the list', (t) => {
  const p = page()
  const button = p.select({
    label: 'Length',
    options: [{ value: '15', label: '15 min' }],
    value: '15'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  click(button)
  t.ok(opened(p, button), 'the list is open')
  const elsewhere = p.doc.createElement('div')
  const event = makeEvent('mousedown')
  event.target = elsewhere
  for (const fn of p.doc.listeners.mousedown || []) fn(event)
  t.is(opened(p, button), undefined, 'and a press elsewhere closes it')
})

test('select: the options can be replaced, and the value follows', (t) => {
  const p = page()
  const button = p.select({
    label: 'Camera',
    options: [{ value: 'a', label: 'FaceTime HD' }],
    value: 'a'
  })
  button.setOptions([
    { value: 'a', label: 'FaceTime HD' },
    { value: 'b', label: 'iPhone' }
  ])
  t.is(button.value, 'a', 'the value is kept when the option is still there')
  button.setOptions([{ value: 'b', label: 'iPhone' }])
  t.is(button.value, 'b', 'and goes to the first option when it is not, as a select does')
  button.value = 'b'
  t.is(button.value, 'b', 'a value of its own is kept')
  button.value = 'zzz'
  t.is(button.value, '', 'one that is not there is not')
})

test('select: an open list follows the options and the value', (t) => {
  const p = page()
  const button = p.select({
    label: 'Camera',
    options: [{ value: 'a', label: 'FaceTime HD' }],
    value: 'a'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  click(button)
  button.setOptions([
    { value: 'a', label: 'FaceTime HD' },
    { value: 'b', label: 'iPhone' }
  ])
  t.is(rows(opened(p, button)).length, 2, 'a device that arrives while it is open is in it')
  button.value = 'b'
  t.ok(ticked(rows(opened(p, button))[1]), 'and the check follows the value')
})

test('select: the focus leaving, or the window changing size, closes the list', (t) => {
  const p = page()
  const button = p.select({
    label: 'Length',
    options: [{ value: '15', label: '15 min' }],
    value: '15'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  click(button)
  button.dispatchEvent(makeEvent('blur'))
  t.is(opened(p, button), undefined, 'the box losing the focus closes it')
  click(button)
  for (const fn of p.win.listeners.resize || []) fn(makeEvent('resize'))
  t.is(opened(p, button), undefined, 'a resize closes it')
  t.is((p.win.listeners.resize || []).length, 0, 'and lets go of the window')
})

test('select: a scroll moves the list with the box, and closes it when the box is gone', (t) => {
  const p = page()
  const button = p.select({
    label: 'Length',
    options: [{ value: '15', label: '15 min' }],
    value: '15'
  })
  place(button, { left: 0, top: 100, width: 200, height: 40 })
  click(button)
  const list = opened(p, button)
  const scrolled = (target) => {
    const event = makeEvent('scroll')
    event.target = target
    for (const fn of p.doc.listeners.scroll || []) fn(event)
  }
  place(button, { left: 0, top: 60, width: 200, height: 40 })
  scrolled(p.doc.body)
  t.is(list.style.top, '106px', 'the list follows the box')
  place(button, { left: 0, top: 70, width: 200, height: 40 })
  scrolled(list)
  t.is(list.style.top, '106px', "and the list's own scrolling leaves it be")
  place(button, { left: 0, top: -80, width: 200, height: 40 })
  scrolled(p.doc.body)
  t.is(opened(p, button), undefined, 'a box scrolled out of the window takes it along')
})

test('select: a box that left the page lets go of the keys', (t) => {
  const p = page()
  const button = p.select({
    label: 'Length',
    options: [{ value: '15', label: '15 min' }],
    value: '15'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  click(button)
  button.remove()
  // Only the window's listener hears it now: a button off the page gets no keys
  const event = makeEvent('keydown', { key: 'ArrowDown' })
  for (const fn of p.win.listeners.keydown || []) fn(event)
  t.is(opened(p, button), undefined, 'its list is gone')
  t.absent(event.stopped, 'and the key goes on to the page')
})

test("select: an open list's keys are not the dialog's or the app's", (t) => {
  const p = page()
  const button = p.select({
    label: 'Length',
    options: [
      { value: '15', label: '15 min' },
      { value: '30', label: '30 min' }
    ],
    value: '15'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  click(button)
  for (const key of ['ArrowDown', 'End', 'x']) {
    const event = press(p, button, key)
    t.ok(event.stopped && event.defaultPrevented, key + ' stays with the select')
  }
  const enter = press(p, button, 'Enter')
  t.ok(enter.stopped && enter.defaultPrevented, 'so does Enter, and it picks')
  t.is(button.value, '30')
})

test('select: a word is searched from where it is, and a space goes in it', (t) => {
  const p = page()
  const button = p.select({
    label: 'Time zone',
    options: [
      { value: 'a', label: 'Lisbon' },
      { value: 'b', label: 'Porto' },
      { value: 'c', label: 'Portland' },
      { value: 'd', label: 'Port Louis' }
    ],
    value: 'a'
  })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  click(button)
  press(p, button, 'p')
  t.is(active(p, button), 1, 'the first letter goes to the next option with it')
  press(p, button, 'o')
  t.is(active(p, button), 1, 'a second one stays on the one that already matches')
  for (const key of ['r', 't', ' ', 'l']) press(p, button, key)
  t.is(active(p, button), 3, 'a space in the middle of a name is a letter, not a pick')
  t.is(button.value, 'a', 'nothing was picked')
  press(p, button, 'Escape')
  click(button)
  press(p, button, 'p')
  press(p, button, 'p')
  t.is(active(p, button), 2, 'the same letter again moves on to the next')
})

test('select: Page Down and Page Up jump, and the pointer moves the highlight', (t) => {
  const p = page()
  const options = Array.from({ length: 20 }, (_, index) => ({
    value: String(index),
    label: 'Zone ' + index
  }))
  const button = p.select({ label: 'Zone', options, value: '0' })
  place(button, { left: 0, top: 0, width: 200, height: 40 })
  click(button)
  press(p, button, 'PageDown')
  t.is(active(p, button), 8, 'Page Down goes eight on')
  press(p, button, 'PageDown')
  press(p, button, 'PageDown')
  t.is(active(p, button), 19, 'and stops at the last one')
  press(p, button, 'PageUp')
  t.is(active(p, button), 11, 'Page Up goes back')
  rows(opened(p, button))[4].dispatchEvent(makeEvent('mousemove'))
  t.is(active(p, button), 4, 'the pointer takes the highlight')
  t.is(
    rows(opened(p, button)).filter((row) => row.classList.contains('is-active')).length,
    1,
    'only one at a time'
  )
})

test('select: a label in a language of its own, and pick on every pick', (t) => {
  const p = page()
  const flagOf = (code) => () => {
    const ring = p.doc.createElement('span')
    ring.className = 'flag'
    ring.dataset.code = code
    return ring
  }
  const button = p.select({
    label: 'Language',
    options: [
      { value: 'en', label: 'English', lang: 'en', icon: flagOf('en') },
      { value: 'ar', label: 'العربية', lang: 'ar', icon: flagOf('ar') },
      { value: 'none', label: 'Plain' }
    ],
    value: 'en'
  })
  place(button, { left: 0, top: 0, width: 220, height: 40 })
  const value = () =>
    button.children.find((child) => child.classList.contains('capy-select__value'))
  t.is(value().getAttribute('lang'), 'en', 'the box says its name in its language')
  t.is(button.children[0].dataset.code, 'en', 'with its mark first')
  const changes = []
  const picks = []
  button.addEventListener('change', () => changes.push(button.value))
  button.addEventListener('pick', () => picks.push(button.value))
  click(button)
  const list = opened(p, button)
  t.alike(
    rows(list).map((row) => row.getAttribute('lang')),
    ['en', 'ar', null],
    'each option in its own language, none where it has none'
  )
  t.alike(
    rows(list).map((row) => row.children[0].dataset.code ?? null),
    ['en', 'ar', null],
    'each with its own mark'
  )
  // The one already picked: no change, but a pick
  press(p, button, 'Enter')
  t.alike(changes, [], 'the same one changes nothing')
  t.alike(picks, ['en'], 'and is picked all the same')
  click(button)
  press(p, button, 'ArrowDown')
  press(p, button, 'Enter')
  t.alike(changes, ['ar'], 'another one is a change')
  t.alike(picks, ['en', 'ar'], 'and a pick')
  t.is(value().getAttribute('lang'), 'ar', 'the box follows the language')
  button.value = 'none'
  t.is(value().getAttribute('lang'), null, 'and drops it for a label with none')
})
