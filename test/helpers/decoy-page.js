// A page for renderer/js/decoy.js: elements with a text, a box that depends on the text (an emoji
// is wider on the page than the canvas says it is), and a count of the writes into them
const fs = require('fs')
const path = require('path')

// js/decoy.js: the decoy of a text
const DECOY = fs
  .readFileSync(path.join(__dirname, '..', '..', 'renderer', 'js', 'decoy.js'), 'utf8')
  .replace(/^export /gm, '')
const { scramble, WORDS } = new Function(DECOY + '\nreturn { scramble, WORDS }')()

// A width for each character: the letters by turns narrow and wide, as in a real font
const widthOf = (char) => (/[ilt1]/.test(char) ? 4 : /[mwMW]/.test(char) ? 13 : 8)

const EMOJI = /\p{Extended_Pictographic}/u
const LINE = 100 // px: a line breaks at this width
const pageWidth = (char) => (EMOJI.test(char) ? 14 : 8) // what the layout gives a character
const canvasWidth = () => 8 // what the canvas measures: no emoji font

class Part {
  constructor(type) {
    this.nodeType = type
    this.parent = null
  }

  get isConnected() {
    return this.parent !== null
  }
}

class Words extends Part {
  constructor(data) {
    super(3)
    this.data = data
  }

  get textContent() {
    return this.data
  }
}

class Box extends Part {
  constructor(tag = 'span') {
    super(1)
    this.localName = tag
    this.childNodes = []
    this.attrs = new Map()
    this.style = {}
    this.writes = 0
    this.classes = new Set()
  }

  set className(value) {
    this.classes = new Set(String(value).split(/\s+/).filter(Boolean))
  }

  get classList() {
    return { contains: (name) => this.classes.has(name) }
  }

  getAttribute(name) {
    return name === 'class' ? [...this.classes].join(' ') || null : (this.attrs.get(name) ?? null)
  }

  setAttribute(name, value) {
    if (name === 'class') this.className = value
    else this.attrs.set(name, String(value))
  }

  hasAttribute(name) {
    return this.attrs.has(name)
  }

  removeAttribute(name) {
    this.attrs.delete(name)
  }

  get firstElementChild() {
    return this.childNodes.find((node) => node.nodeType === 1) || null
  }

  append(...nodes) {
    for (const node of nodes) {
      node.parent = this
      this.childNodes.push(node)
    }
  }

  replaceChildren(...nodes) {
    this.writes++
    for (const node of this.childNodes) node.parent = null
    this.childNodes = []
    this.append(...nodes)
  }

  remove() {
    this.parent.childNodes = this.parent.childNodes.filter((node) => node !== this)
    this.parent = null
  }

  cloneNode(deep) {
    const copy = new Box(this.localName)
    copy.classes = new Set(this.classes)
    copy.attrs = new Map(this.attrs)
    if (deep) {
      copy.append(
        ...this.childNodes.map((node) =>
          node.nodeType === 3 ? new Words(node.data) : node.cloneNode(true)
        )
      )
    }
    return copy
  }

  get textContent() {
    return this.childNodes.map((node) => node.textContent).join('')
  }

  // The selectors js/decoy.js asks: a list of classes, each maybe inside another one (' ' or
  // ' > ') or with a :not(.class), and where the decoy is
  matches(selector) {
    return selector.split(',').some((one) => fits(this, one.trim().split(/\s+/)))
  }

  closest(selector) {
    for (let node = this; node?.classes; node = node.parent) {
      if (selector === '.privacy-decoy' && node.classes.has('privacy-decoy')) return node
      if (selector === '.is-revealed' && node.classes.has('is-revealed')) return node
    }
    return null
  }

  querySelectorAll(selector) {
    const out = []
    const walk = (node) => {
      for (const kid of node.childNodes || []) {
        if (kid.nodeType !== 1) continue
        if (kid.matches(selector)) out.push(kid)
        walk(kid)
      }
    }
    walk(this)
    return out
  }

  // The room the words take: one line as wide as they are, or lines of LINE px
  get width() {
    const walk = (node, decoy) => {
      if (node.nodeType === 3) {
        const spacing = decoy ? parseFloat(decoy.style.letterSpacing || 0) : 0
        return [...node.data].reduce((sum, char) => sum + pageWidth(char) + spacing, 0)
      }
      const inside = node.classes.has('privacy-decoy') ? node : decoy
      return node.childNodes.reduce((sum, kid) => sum + walk(kid, inside), 0)
    }
    return walk(this, null)
  }

  get lines() {
    return Math.max(1, Math.ceil(this.width / LINE - 1e-9))
  }

  getBoundingClientRect() {
    return { width: Math.min(this.width, LINE), height: 20 * this.lines }
  }

  getClientRects() {
    // a box a line, and an empty one the page leaves at a break
    return Array.from({ length: this.lines }, (_, at) => ({
      top: 20 * at,
      bottom: 20 * at + 18,
      width: 10
    })).concat([{ top: 0, bottom: 0, width: 0 }])
  }
}

// One selector of a list, read from its end: `.a .b`, `.a > .b`, `.a:not(.c)`, `[mark]`; a tag
// is nothing these boxes have
function fits(node, parts) {
  const own = (box, part) => {
    const mark = /^\[([\w-]+)\]$/.exec(part)
    if (mark) return !!box?.attrs?.has(mark[1])
    const match = /^\.([\w-]+)(?::not\(\.([\w-]+)\))?$/.exec(part)
    return !!match && !!box?.classes?.has(match[1]) && !(match[2] && box.classes.has(match[2]))
  }
  const rest = [...parts]
  if (!own(node, rest.pop())) return false
  let at = node
  while (rest.length > 0) {
    const part = rest.pop()
    if (part === '>') {
      at = at.parent
      if (!own(at, rest.pop())) return false
      continue
    }
    do {
      at = at.parent
    } while (at?.classes && !own(at, part))
    if (!at?.classes) return false
  }
  return true
}

function decoys() {
  const document = {
    createElement: (tag) =>
      tag === 'canvas'
        ? { getContext: () => ({ measureText: (char) => ({ width: canvasWidth(char) }) }) }
        : new Box(tag),
    createTextNode: (data) => new Words(data)
  }
  const window = {
    getComputedStyle: () => ({
      fontStyle: 'normal',
      fontWeight: '400',
      fontSize: '14px',
      fontFamily: 'Figtree',
      verticalAlign: 'baseline'
    })
  }
  const api = new Function(
    'document',
    'window',
    DECOY + '\nreturn { hide, show, rewrite, hidden, seeded }'
  )(document, window)
  // a bubble of the page, with its words, in a list
  const list = new Box()
  list.parent = new Box()
  api.bubble = (words) => {
    const bubble = new Box()
    bubble.className = 'bubble__text'
    bubble.append(new Words(words))
    list.append(bubble)
    return bubble
  }
  return api
}

// A box of the page with a class and words
function box(className, words, tag = 'span') {
  const element = new Box(tag)
  element.className = className
  if (words !== undefined) element.append(new Words(words))
  return element
}

module.exports = { scramble, WORDS, widthOf, Words, Box, box, decoys }
