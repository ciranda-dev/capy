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

  function js(code, ...args) {
    const source = typeof code === 'function' ? `(${code})(...${JSON.stringify(args)})` : code
    return contents.executeJavaScript(source, true)
  }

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

  function until(code, what, opts = {}) {
    const { ms = 30000, every = 250, args = [] } = typeof opts === 'number' ? { ms: opts } : opts
    return poll(() => js(code, ...args), what, ms, every)
  }

  async function expect(code, what, opts) {
    const value = await until(code, what, opts)
    out.check(true, what)
    return value
  }

  async function click(text, { within = null, timeout = 15000 } = {}) {
    await until(clickText, `a "${text}" button to click` + (within ? ` in ${within}` : ''), {
      ms: timeout,
      every: 150,
      args: [text, within, CLICKABLE]
    })
    out.file(`clicked "${text}"`)
  }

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

  async function pick(paths, selector = 'form.composer input[type=file]:not([accept])') {
    const dbg = contents.debugger
    if (!dbg.isAttached()) dbg.attach('1.3')
    const { root } = await dbg.sendCommand('DOM.getDocument', { depth: 0 })
    const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector })
    if (!nodeId) throw out.timeout(`the file input ${selector}`, 0)
    await dbg.sendCommand('DOM.setFileInputFiles', { files: [].concat(paths), nodeId })
    out.file('picked ' + [].concat(paths).join(', '))
  }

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
