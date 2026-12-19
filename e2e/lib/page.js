// Driving the window's page from the main process: run code in it, wait for it, click, type,
// pick files and take screenshots
const fs = require('fs')
const path = require('path')

const CLICKABLE = [
  'button',
  '[role=button]',
  '[role=menuitem]',
  '[role=menuitemradio]',
  '[role=tab]',
  '[role=option]',
  '[role=switch]',
  '[role=radio]',
  'a',
  'label',
  'summary'
].join(', ')

function createPage(win, out, work) {
  const contents = win.webContents

  // Runs `code` in the page and resolves with its value (a promise is awaited). `code` is a
  // string, or a function serialized with its JSON arguments: js((sel) => !!$(sel), '.x')
  function js(code, ...args) {
    const source = typeof code === 'function' ? `(${code})(...${JSON.stringify(args)})` : code
    return contents.executeJavaScript(source, true)
  }

  // Polls `fn` (in the main process, may be async) until it resolves truthy, and resolves with
  // that value; past `ms` it prints `FAIL what` and throws, which ends the role. A throw from
  // `fn` counts as falsy
  async function poll(fn, what, ms = 30000, every = 250) {
    const started = Date.now()
    let last = null
    while (Date.now() - started < ms) {
      try {
        const value = await fn()
        if (value) return value
      } catch (err) {
        last = err
      }
      await sleep(every)
    }
    if (last) out.file('last error while waiting: ' + last.message)
    throw out.timeout(what, ms)
  }

  // poll() for page code: `code` is a string or a page function. The third argument is the
  // timeout in ms, or { ms, every, args } with `args` for the function
  function until(code, what, opts = {}) {
    const { ms = 30000, every = 250, args = [] } = typeof opts === 'number' ? { ms: opts } : opts
    return poll(() => js(code, ...args), what, ms, every)
  }

  // until() that prints `PASS what` when it holds
  async function expect(code, what, opts) {
    const value = await until(code, what, opts)
    out.check(true, what)
    return value
  }

  // Clicks the first visible, enabled button (or tab, menu item, link, label) whose text,
  // aria-label or title is `text`, or that holds an element with exactly that text (a leaf, or
  // its own words beside a tag); waits for one up to `timeout`. `within` narrows it to a selector
  async function click(text, { within = null, timeout = 15000 } = {}) {
    await until(clickText, `a "${text}" button to click` + (within ? ` in ${within}` : ''), {
      ms: timeout,
      every: 150,
      args: [text, within, CLICKABLE]
    })
    out.file(`clicked "${text}"`)
  }

  // Clicks the first element matching `selector` once it exists and isn't disabled
  async function clickSelector(selector, { timeout = 15000 } = {}) {
    await until(
      (sel) => {
        const el = document.querySelector(sel)
        if (!el || el.disabled) return false
        el.click()
        return true
      },
      `${selector} to click`,
      { ms: timeout, every: 150, args: [selector] }
    )
    out.file(`clicked ${selector}`)
  }

  // Sets an input's or textarea's value as typing would and fires `input`
  async function type(selector, text, { timeout = 15000 } = {}) {
    await until(
      (sel, value) => {
        const el = document.querySelector(sel)
        if (!el || el.disabled) return false
        el.focus()
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set
        if (setter) setter.call(el, value)
        else el.value = value
        el.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      },
      `${selector} to type in`,
      { ms: timeout, every: 150, args: [selector, text] }
    )
  }

  // A key press (keydown then keyup) on the element matching `selector`
  async function key(selector, name, init = {}) {
    await until(
      (sel, k, extra) => {
        const el = document.querySelector(sel)
        if (!el) return false
        const opts = { key: k, bubbles: true, cancelable: true, ...extra }
        el.dispatchEvent(new window.KeyboardEvent('keydown', opts))
        el.dispatchEvent(new window.KeyboardEvent('keyup', opts))
        return true
      },
      `${selector} for the ${name} key`,
      { every: 150, args: [selector, name, init] }
    )
  }

  // Gives the file input real files with paths, as a person picking them would (DevTools'
  // DOM.setFileInputFiles). The default is the composer's attach input for any file (Attach's
  // photos and videos one and the GIF tab's have an accept)
  async function pick(paths, selector = 'form.composer input[type=file]:not([accept])') {
    const dbg = contents.debugger
    if (!dbg.isAttached()) dbg.attach('1.3')
    const { root } = await dbg.sendCommand('DOM.getDocument', { depth: 0 })
    const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector })
    if (!nodeId) throw out.timeout(`the file input ${selector}`, 0)
    await dbg.sendCommand('DOM.setFileInputFiles', { files: [].concat(paths), nodeId })
    out.file('picked ' + [].concat(paths).join(', '))
  }

  // A PNG of the window in <work>/shots/<role>-<name>.png; resolves with its path
  async function shot(name) {
    const dir = path.join(work, 'shots')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `${out.role}-${name}.png`)
    const image = await contents.capturePage()
    fs.writeFileSync(file, image.toPNG())
    out.file('shot ' + file)
    return file
  }

  return { js, poll, until, expect, click, clickSelector, type, key, pick, shot }
}

// In the page: find and click an element by its text
function clickText(text, within, clickable) {
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const root = within ? document.querySelector(within) : document
  if (!root) return false
  const visible = (el) => el.getClientRects().length > 0
  const matches = (el) => {
    if (norm(el.textContent) === text) return true
    if (norm(el.getAttribute('aria-label')) === text || norm(el.title) === text) return true
    for (const child of el.querySelectorAll('*')) {
      if (child.children.length === 0 && norm(child.textContent) === text) return true
      // or whose own words are exactly that, beside a tag of its own (the sign-in screen's
      // "Link to my account" with its Usual pill)
      const own = [...child.childNodes].filter((node) => node.nodeType === 3)
      if (own.length > 0 && norm(own.map((node) => node.data).join('')) === text) return true
    }
    return false
  }
  const found = [...root.querySelectorAll(clickable)].filter(
    (el) => !el.disabled && el.getAttribute('aria-disabled') !== 'true' && matches(el)
  )
  const el = found.find(visible) || found[0]
  if (!el) return false
  el.click()
  return true
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

module.exports = { createPage, sleep }
