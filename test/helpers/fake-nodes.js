// The fake DOM's nodes (test/helpers/fake-dom.js): Node, Text, DocumentFragment and Element with
// the attributes, tree edits, selectors and no-op browser methods the views use.
const { parseChain, matchesChain } = require('./fake-selectors.js')

const SVG_TAG = /^<\s*([a-zA-Z][\w-]*)/

class FakeNode {
  constructor(type) {
    this.nodeType = type
    this.parentNode = null
    this.childNodes = []
    this._listeners = new Map()
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null
  }

  get firstChild() {
    return this.childNodes[0] || null
  }

  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] || null
  }

  get nextSibling() {
    const list = this.parentNode?.childNodes || []
    return list[list.indexOf(this) + 1] || null
  }

  get previousSibling() {
    const list = this.parentNode?.childNodes || []
    const at = list.indexOf(this)
    return at > 0 ? list[at - 1] : null
  }

  get isConnected() {
    let node = this
    while (node.parentNode) node = node.parentNode
    return node === globalThis.document?.documentElement
  }

  get ownerDocument() {
    return globalThis.document
  }

  addEventListener(type, fn) {
    if (typeof fn !== 'function' && !fn?.handleEvent) return
    if (!this._listeners.has(type)) this._listeners.set(type, new Set())
    this._listeners.get(type).add(fn)
  }

  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn)
  }

  // Runs the listeners as the browser does: one that throws doesn't stop the others, and what
  // it threw is an uncaught error (the test counts those)
  dispatchEvent(event) {
    if (!event.target) {
      try {
        event.target = this
      } catch {}
    }
    for (const fn of [...(this._listeners.get(event.type) || [])]) {
      try {
        if (typeof fn === 'function') fn.call(this, event)
        else fn.handleEvent(event)
      } catch (err) {
        process.emit('uncaughtException', err)
      }
    }
    return !event.defaultPrevented
  }

  contains(node) {
    while (node) {
      if (node === this) return true
      node = node.parentNode
    }
    return false
  }

  _adopt(child) {
    if (child.nodeType === 11) {
      const kids = [...child.childNodes]
      child.childNodes = []
      return kids.flatMap((kid) => this._adopt(kid))
    }
    if (child.parentNode) child.parentNode._drop(child)
    child.parentNode = this
    return [child]
  }

  _drop(child) {
    const at = this.childNodes.indexOf(child)
    if (at !== -1) this.childNodes.splice(at, 1)
    child.parentNode = null
  }

  _wrap(value) {
    return value instanceof FakeNode ? value : new FakeText(String(value))
  }

  appendChild(child) {
    this.childNodes.push(...this._adopt(child))
    return child
  }

  append(...nodes) {
    for (const node of nodes) this.appendChild(this._wrap(node))
  }

  prepend(...nodes) {
    const adopted = nodes.flatMap((node) => this._adopt(this._wrap(node)))
    this.childNodes.unshift(...adopted)
  }

  insertBefore(child, ref) {
    const adopted = this._adopt(child)
    const at = ref ? this.childNodes.indexOf(ref) : -1
    if (at === -1) this.childNodes.push(...adopted)
    else this.childNodes.splice(at, 0, ...adopted)
    return child
  }

  removeChild(child) {
    this._drop(child)
    return child
  }

  replaceChild(next, old) {
    this.insertBefore(next, old)
    this._drop(old)
    return old
  }

  replaceChildren(...nodes) {
    for (const child of [...this.childNodes]) child.parentNode = null
    this.childNodes = []
    this.append(...nodes)
  }

  remove() {
    this.parentNode?._drop(this)
  }

  before(...nodes) {
    if (!this.parentNode) return
    for (const node of nodes) this.parentNode.insertBefore(this._wrap(node), this)
  }

  after(...nodes) {
    if (!this.parentNode) return
    const next = this.nextSibling
    for (const node of nodes) this.parentNode.insertBefore(this._wrap(node), next)
  }

  replaceWith(...nodes) {
    if (!this.parentNode) return
    this.before(...nodes)
    this.remove()
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join('')
  }

  set textContent(value) {
    this.replaceChildren()
    if (value !== null && value !== undefined && value !== '') this.append(String(value))
  }

  cloneNode(deep) {
    const copy = this.nodeType === 3 ? new FakeText(this.data) : new FakeElement(this.localName)
    if (this.nodeType === 1) {
      copy._attrs = new Map(this._attrs)
      Object.assign(copy.dataset, this.dataset)
    }
    if (deep) for (const child of this.childNodes) copy.appendChild(child.cloneNode(true))
    return copy
  }
}

class FakeText extends FakeNode {
  constructor(data) {
    super(3)
    this.data = data
  }

  get textContent() {
    return this.data
  }

  set textContent(value) {
    this.data = String(value)
  }

  get nodeValue() {
    return this.data
  }
}

class FakeFragment extends FakeNode {
  constructor() {
    super(11)
  }

  get children() {
    return this.childNodes.filter((node) => node.nodeType === 1)
  }

  get firstElementChild() {
    return this.children[0] || null
  }

  querySelector(selector) {
    return FakeElement.prototype.querySelector.call(this, selector)
  }

  querySelectorAll(selector) {
    return FakeElement.prototype.querySelectorAll.call(this, selector)
  }
}

function styleObject() {
  const values = new Map()
  const target = {
    setProperty: (name, value) => values.set(name, String(value)),
    getPropertyValue: (name) => values.get(name) || '',
    removeProperty: (name) => values.delete(name)
  }
  return new Proxy(target, {
    get: (obj, key) =>
      key in obj ? obj[key] : typeof key === 'string' ? values.get(key) || '' : undefined,
    set: (obj, key, value) => {
      values.set(key, String(value))
      return true
    }
  })
}

function canvasContext() {
  const ctx = new Proxy(
    {},
    {
      get: (obj, key) => {
        if (key in obj) return obj[key]
        if (key === 'measureText') return (text) => ({ width: String(text).length * 6 })
        if (key === 'getImageData' || key === 'createImageData') {
          return (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)) })
        }
        if (key === 'canvas') return null
        return () => ctx
      },
      set: (obj, key, value) => {
        obj[key] = value
        return true
      }
    }
  )
  return ctx
}

class FakeElement extends FakeNode {
  constructor(tag, ns = null) {
    super(1)
    this.localName = String(tag).toLowerCase()
    this.namespaceURI = ns
    this._attrs = new Map()
    this.dataset = {}
    this.style = styleObject()
    this.hidden = false
    this.inert = false
    this.disabled = false
    this.checked = false
    this.value = ''
    this.scrollTop = 0
    this.scrollLeft = 0
    this.tabIndex = -1
    this.open = false
    const element = this
    this.classList = {
      _set: () => new Set(element.className.split(/\s+/).filter(Boolean)),
      add: (...names) => {
        const set = element.classList._set()
        for (const name of names) set.add(name)
        element.className = [...set].join(' ')
      },
      remove: (...names) => {
        const set = element.classList._set()
        for (const name of names) set.delete(name)
        element.className = [...set].join(' ')
      },
      toggle: (name, force) => {
        const set = element.classList._set()
        const on = force === undefined ? !set.has(name) : !!force
        if (on) set.add(name)
        else set.delete(name)
        element.className = [...set].join(' ')
        return on
      },
      contains: (name) => element.classList._set().has(name),
      replace: (a, b) => {
        element.classList.remove(a)
        element.classList.add(b)
      },
      get length() {
        return element.classList._set().size
      },
      [Symbol.iterator]: () => element.classList._set()[Symbol.iterator]()
    }
    if (this.localName === 'template') this.content = new FakeFragment()
  }

  get tagName() {
    return this.localName.toUpperCase()
  }

  get nodeName() {
    return this.tagName
  }

  get className() {
    return this._attrs.get('class') || ''
  }

  set className(value) {
    this._attrs.set('class', String(value))
  }

  get id() {
    return this._attrs.get('id') || ''
  }

  set id(value) {
    this._attrs.set('id', String(value))
  }

  get title() {
    return this._attrs.get('title') || ''
  }

  set title(value) {
    this._attrs.set('title', String(value))
  }

  get children() {
    return this.childNodes.filter((node) => node.nodeType === 1)
  }

  get childElementCount() {
    return this.children.length
  }

  get firstElementChild() {
    return this.children[0] || null
  }

  get lastElementChild() {
    const kids = this.children
    return kids[kids.length - 1] || null
  }

  get nextElementSibling() {
    let node = this.nextSibling
    while (node && node.nodeType !== 1) node = node.nextSibling
    return node
  }

  get previousElementSibling() {
    let node = this.previousSibling
    while (node && node.nodeType !== 1) node = node.previousSibling
    return node
  }

  get attributes() {
    return [...this._attrs].map(([name, value]) => ({ name, value }))
  }

  setAttribute(name, value) {
    this._attrs.set(String(name), String(value))
  }

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null
  }

  hasAttribute(name) {
    return this._attrs.has(name)
  }

  removeAttribute(name) {
    this._attrs.delete(name)
  }

  toggleAttribute(name, force) {
    const on = force === undefined ? !this._attrs.has(name) : !!force
    if (on) this._attrs.set(name, '')
    else this._attrs.delete(name)
    return on
  }

  get innerHTML() {
    return this._html || ''
  }

  // Markup from the app's own constants (icons, an SVG): one element of its first tag stands in
  set innerHTML(value) {
    this._html = String(value)
    this.replaceChildren()
    const holder = this.localName === 'template' ? this.content : this
    if (holder !== this) holder.replaceChildren()
    const match = SVG_TAG.exec(this._html.trim())
    if (match) holder.appendChild(new FakeElement(match[1]))
    else if (this._html) holder.appendChild(new FakeText(this._html))
  }

  get outerHTML() {
    return '<' + this.localName + '>' + this.textContent + '</' + this.localName + '>'
  }

  insertAdjacentElement(where, element) {
    if (where === 'beforebegin') this.before(element)
    else if (where === 'afterend') this.after(element)
    else if (where === 'afterbegin') this.prepend(element)
    else this.append(element)
    return element
  }

  insertAdjacentText(where, text) {
    this.insertAdjacentElement(where, new FakeText(String(text)))
  }

  matches(selector) {
    return String(selector)
      .split(',')
      .some((one) => matchesChain(this, parseChain(one.trim())))
  }

  closest(selector) {
    let node = this
    while (node && node.nodeType === 1) {
      if (node.matches(selector)) return node
      node = node.parentNode
    }
    return null
  }

  querySelectorAll(selector) {
    const out = []
    const chains = String(selector)
      .split(',')
      .map((one) => parseChain(one.trim()))
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) continue
        if (chains.some((chain) => matchesChain(child, chain, this))) out.push(child)
        walk(child)
      }
    }
    walk(this)
    return out
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null
  }

  getElementsByTagName(tag) {
    return this.querySelectorAll(tag)
  }

  getElementsByClassName(name) {
    return this.querySelectorAll('.' + name)
  }

  getBoundingClientRect() {
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }
  }

  getClientRects() {
    return []
  }

  get offsetWidth() {
    return 0
  }

  get offsetHeight() {
    return 0
  }

  get offsetTop() {
    return 0
  }

  get offsetLeft() {
    return 0
  }

  get offsetParent() {
    return this.parentElement
  }

  get clientWidth() {
    return 0
  }

  get clientHeight() {
    return 0
  }

  get scrollHeight() {
    return 0
  }

  get scrollWidth() {
    return 0
  }

  focus() {
    if (globalThis.document) globalThis.document.activeElement = this
  }

  blur() {}
  click() {
    this.dispatchEvent(new globalThis.Event('click'))
  }

  scrollIntoView() {}
  scrollTo() {}
  scrollBy() {}
  select() {}
  setSelectionRange() {}
  setPointerCapture() {}
  releasePointerCapture() {}
  hasPointerCapture() {
    return false
  }

  requestFullscreen() {
    return Promise.resolve()
  }

  animate() {
    return { finished: Promise.resolve(), cancel() {}, finish() {}, onfinish: null }
  }

  getAnimations() {
    return []
  }

  showModal() {
    this.open = true
  }

  show() {
    this.open = true
  }

  close() {
    this.open = false
  }

  showPopover() {}
  hidePopover() {}
  togglePopover() {}

  getContext() {
    return canvasContext()
  }

  toDataURL() {
    return 'data:image/png;base64,'
  }

  toBlob(fn) {
    fn(null)
  }

  play() {
    return Promise.resolve()
  }

  pause() {}
  load() {}
  getTotalLength() {
    return 0
  }

  getBBox() {
    return { x: 0, y: 0, width: 0, height: 0 }
  }

  checkValidity() {
    return true
  }

  reportValidity() {
    return true
  }
}

module.exports = { FakeNode, FakeText, FakeFragment, FakeElement, styleObject }
