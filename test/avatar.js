const test = require('brittle')
const fs = require('fs')
const path = require('path')

// Avatars and their photos: which ones open their photo big, how the keyboard and screen readers
// see them, and what the viewer is told. The renderer's module is an ES module, so it is read and
// evaluated here (as test/select.js does) with a small DOM stand-in.

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'ui', 'avatar.js')
const SOURCE = fs.readFileSync(FILE, 'utf8')
const BODY = SOURCE.replace(/^import .*$/gm, '').replace(/^export /gm, '')

const PHOTO = 'data:image/webp;base64,UklGRg=='
const KEY = 'ab12' + 'c'.repeat(60)

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.children = []
    this.parent = null
    this.attributes = {}
    this.dataset = {}
    this.classes = new Set()
    this.tabIndex = -1
    this.text = ''
    this.props = {}
    const element = this
    this.style = {
      setProperty: (name, value) => (element.props[name] = value),
      getPropertyValue: (name) => element.props[name] || ''
    }
    this.classList = {
      add: (name) => element.classes.add(name),
      contains: (name) => element.classes.has(name),
      toggle: (name, on) => {
        if (on) element.classes.add(name)
        else element.classes.delete(name)
      }
    }
  }

  set className(value) {
    this.classes = new Set(String(value).split(/\s+/).filter(Boolean))
  }

  set textContent(value) {
    this.text = String(value)
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value)
  }

  removeAttribute(name) {
    delete this.attributes[name]
    if (name === 'tabindex') this.tabIndex = -1 // as a span's does
  }

  prepend(child) {
    child.parent = this
    this.children.unshift(child)
  }

  append(child) {
    child.parent = this
    this.children.push(child)
  }

  remove() {
    this.parent.children = this.parent.children.filter((child) => child !== this)
  }

  // Only the selectors the module asks for
  querySelector(selector) {
    const photo = selector.includes('avatar__photo')
    return photo ? this.children.find((child) => child.classes.has('avatar__photo')) || null : null
  }

  querySelectorAll() {
    return page.avatars.filter((element) => element.dataset.key)
  }

  matches(selector) {
    const zoom = /\[data-zoom(?:=['"](\w+)['"])?\]/.exec(selector)
    return (
      this.classes.has('avatar') &&
      (!selector.includes('avatar--photo') || this.classes.has('avatar--photo')) &&
      (zoom ? this.dataset.zoom !== undefined && (!zoom[1] || this.dataset.zoom === zoom[1]) : true)
    )
  }

  closest(selector) {
    if (selector === '.avatar__online') return this.classes.has('avatar__online') ? this : null
    return this.matches(selector) ? this : null
  }
}

const page = { avatars: [] }

function load() {
  const listeners = {}
  // the privacy screen (js/privacy.js) hangs a class on <html>: off unless a test turns it on
  const screen = { on: false }
  const document = {
    documentElement: {
      classList: { contains: (name) => name === 'privacy-on' && screen.on }
    },
    createElement(tag) {
      const element = new El(tag)
      if (tag === 'span') page.avatars.push(element)
      return element
    },
    querySelectorAll: () => page.avatars.filter((element) => element.dataset.key),
    addEventListener: (type, fn) => (listeners[type] = fn)
  }
  // an avatar's look as the page computes it: the pastel and the ink of the stylesheet
  const window = {
    getComputedStyle: () => ({
      backgroundColor: 'rgb(242, 196, 122)',
      getPropertyValue: (name) => (name === '--avatar-ink' ? ' #1a1030' : '')
    })
  }
  const opened = []
  const t = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, name) => vars[name])
  const factory = new Function(
    'document',
    'window',
    't',
    'openViewer',
    `${BODY}\nreturn { avatar, setPhoto, whoIs, letterPicture }`
  )
  return {
    ...factory(document, window, t, (options) => opened.push(options)),
    listeners,
    opened,
    screen
  }
}

function click(m, target) {
  const event = {
    target,
    defaultPrevented: false,
    stopped: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    stopPropagation() {
      this.stopped = true
    }
  }
  m.listeners.click(event)
  return event
}

function press(m, target, key) {
  const event = {
    key,
    target,
    defaultPrevented: false,
    stopped: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    stopPropagation() {
      this.stopped = true
    }
  }
  m.listeners.keydown(event)
  return event
}

test('should name who a photo shows, once', (t) => {
  const m = load()
  t.alike(m.whoIs('Ana', KEY), { name: 'Ana', tag: '#ab12' })
  t.alike(m.whoIs('  Ana  ', KEY), { name: 'Ana', tag: '#ab12' }, 'trimmed')
  t.alike(m.whoIs('ab12', KEY), { name: '', tag: '#ab12' }, 'the views pass the tag as the name')
  t.alike(m.whoIs('#ab12', KEY), { name: '', tag: '#ab12' })
  t.alike(m.whoIs('', KEY), { name: '', tag: '#ab12' }, 'no name')
  t.alike(m.whoIs(undefined, KEY), { name: '', tag: '#ab12' })
})

test('should do nothing for an avatar without zoom', (t) => {
  const m = load()
  const quiet = m.avatar({ key: KEY, name: 'Ana', photo: PHOTO })
  t.absent(quiet.dataset.zoom, 'no zoom asked for')
  t.absent(click(m, quiet).defaultPrevented, 'a photo alone opens nothing')
  const letter = m.avatar({ key: KEY, name: 'Ana' })
  t.absent(click(m, letter).defaultPrevented, 'nor does a letter')
  t.is(letter.attributes['aria-hidden'], 'true', 'a decoration')
  t.is(m.opened.length, 0)
})

test('should open a letter big from a zoomable avatar with no photo, as a button', (t) => {
  const m = load()
  const face = m.avatar({ key: KEY, name: 'Ana', look: 2, zoom: true })
  t.is(face.attributes.role, 'button', 'a letter is a button too (11.1)')
  t.is(face.attributes['aria-hidden'], undefined)
  t.is(face.attributes['aria-label'], 'See Ana’s profile')
  t.is(face.tabIndex, 0, 'the keyboard reaches it')

  const event = click(m, face)
  t.ok(event.defaultPrevented && event.stopped, 'what is under the avatar does not act as well')
  t.is(m.opened.length, 1)
  const [view] = m.opened
  t.is(view.profile, true)
  t.is(view.tint, 'var(--look-2)', 'the ring takes the look')
  t.is(view.caption().children[0].text, 'Ana')
  t.is(view.caption().children.at(-1).text, '#ab12')
  const src = view.photos[0].src
  t.ok(src.startsWith('data:image/svg+xml;charset=utf-8,'), 'a picture the app drew')
  const svg = decodeURIComponent(src.slice(src.indexOf(',') + 1))
  t.ok(svg.includes('>A</text>'), 'the letter, large')
  t.ok(svg.includes('fill="rgb(242, 196, 122)"'), 'on the colour of their look')
  t.ok(svg.includes('fill="#1a1030"'), 'in the ink of the avatar')
  t.is(view.photos[0].alt, 'Ana')

  m.opened.length = 0
  press(m, face, 'Enter')
  press(m, face, ' ')
  t.is(m.opened.length, 2, 'Enter and Space open it')

  const row = m.avatar({ key: KEY, name: 'Ana', zoom: 'pointer' })
  t.is(row.attributes['aria-hidden'], 'true', 'inside a row that is a button, a click only')
  t.ok(click(m, row).defaultPrevented)
  t.is(m.opened.length, 3)
})

test('should draw a letter that is a name, never markup', (t) => {
  const m = load()
  const evil = m.letterPicture('<', 'red', '"><script>')
  const svg = decodeURIComponent(evil.slice(evil.indexOf(',') + 1))
  t.ok(svg.includes('>&#60;</text>'), 'the letter is escaped')
  t.absent(svg.includes('<script'), 'a colour that is not one falls back')
  t.ok(svg.includes('fill="#1a1030"') && svg.includes('fill="red"'))
  const quote = decodeURIComponent(m.letterPicture('"', '#fff', '#000').split(',')[1])
  t.ok(quote.includes('>&#34;</text>'))
  const nobody = m.avatar({ zoom: true })
  click(m, nobody)
  const text = decodeURIComponent(m.opened[0].photos[0].src.split(',')[1])
  t.ok(text.includes('>?</text>'), 'no name is a question mark, as the avatar shows')
})

test('should open a photo big from a zoomable avatar, as a button', (t) => {
  const m = load()
  const face = m.avatar({ key: KEY, name: 'Ana', look: 2, photo: PHOTO, zoom: true })
  t.is(face.attributes.role, 'button')
  t.is(face.attributes['aria-hidden'], undefined, 'not hidden from screen readers')
  t.is(face.attributes['aria-label'], 'See Ana’s photo')
  t.is(face.tabIndex, 0, 'the keyboard reaches it')

  const event = click(m, face)
  t.ok(event.defaultPrevented && event.stopped, 'what is under the avatar does not act as well')
  t.is(m.opened.length, 1)
  const [view] = m.opened
  t.is(view.profile, true)
  t.is(view.photos[0].src, PHOTO)
  t.is(view.photos.length, 1, 'one photo, so no arrows')
  t.is(view.tint, 'var(--look-2)', 'the ring takes the look')
  t.is(view.caption().children.at(-1).text, '#ab12')
  t.is(view.caption().children[0].text, 'Ana')

  m.opened.length = 0
  const enter = press(m, face, 'Enter')
  t.ok(enter.defaultPrevented, 'Enter opens it')
  press(m, face, ' ')
  t.is(m.opened.length, 2, 'and so does Space')
  m.opened.length = 0
  press(m, face, 'a')
  press(m, m.avatar({ key: KEY, photo: PHOTO, zoom: 'pointer' }), 'Enter')
  t.is(m.opened.length, 0, 'other keys, and an avatar inside a button, are left alone')
})

test('should keep an avatar inside a button to the pointer, and the status dot out of it', (t) => {
  const m = load()
  const face = m.avatar({ key: KEY, name: 'Ana', photo: PHOTO, zoom: 'pointer' })
  t.is(face.attributes['aria-hidden'], 'true', 'the row around it is the button')
  t.is(face.tabIndex, -1)
  t.ok(click(m, face).defaultPrevented, 'a click opens the photo')
  t.is(m.opened.length, 1)

  const dot = new El('span')
  dot.classes.add('avatar__online')
  dot.matches = () => false
  dot.closest = (selector) => (selector === '.avatar__online' ? dot : null)
  const target = Object.create(face)
  target.closest = (selector) => (selector === '.avatar__online' ? dot : face)
  t.absent(click(m, target).defaultPrevented, 'the dot is the status, not the photo')
  t.is(m.opened.length, 1)
})

test('should follow a photo arriving and going', (t) => {
  const m = load()
  const face = m.avatar({ key: KEY, name: 'Ana', zoom: true })
  t.is(face.attributes['aria-label'], 'See Ana’s profile')
  m.setPhoto(KEY, PHOTO)
  t.is(face.attributes.role, 'button', 'it stays a button when the photo comes')
  t.is(face.attributes['aria-label'], 'See Ana’s photo', 'and says what it opens')
  t.is(face.tabIndex, 0)
  t.is(face.attributes['aria-hidden'], undefined)
  click(m, face)
  t.is(m.opened.at(-1).photos[0].src, PHOTO, 'the photo, not the letter')
  m.setPhoto(KEY, null)
  t.is(face.attributes.role, 'button', 'and when it goes')
  t.is(face.attributes['aria-label'], 'See Ana’s profile')
  click(m, face)
  t.ok(m.opened.at(-1).photos[0].src.startsWith('data:image/svg+xml'), 'the letter again')
})

test('should label an unnamed person by the tag, and take the tag from who', (t) => {
  const m = load()
  const draft = m.avatar({ name: 'ab12', photo: PHOTO, zoom: true, who: KEY })
  t.is(draft.attributes['aria-label'], 'See #ab12’s photo')
  t.absent(draft.dataset.key, 'no key, so no photo of the account repaints a draft')
  click(m, draft)
  const caption = m.opened[0].caption()
  t.is(caption.children.length, 1, 'just the tag')
  t.is(caption.children[0].text, '#ab12')
})

test('should not open a picture big while the privacy screen is on', (t) => {
  const m = load()
  m.screen.on = true
  const face = m.avatar({ key: KEY, name: 'Ana', look: 2, photo: PHOTO, zoom: true })
  const event = click(m, face)
  t.ok(event.defaultPrevented && event.stopped, 'what is under the avatar does not act either')
  t.is(m.opened.length, 0, 'no viewer: the pointer shows it where it is (1.0.17)')
  press(m, face, 'Enter')
  t.is(m.opened.length, 0, 'nor by the keyboard')
  const letter = m.avatar({ key: KEY, name: 'Ana', zoom: true })
  click(m, letter)
  t.is(m.opened.length, 0, 'nor a letter, drawn big with the name under it')

  m.screen.on = false
  click(m, face)
  t.is(m.opened.length, 1, 'the screen off: it opens again')
})
