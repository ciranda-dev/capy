const { clipboard } = require('electron')
const { INPUT, FORM } = require('./consts')

// Page helpers: the room's blocks and inline code as they show, a bubble by its text
async function install(h) {
  await h.js(`
    window.blocks = () =>
      [...document.querySelectorAll('#pane-chat ol.messages .code-block')].map((box) => {
        const pre = box.querySelector('.code-block__pre')
        const style = getComputedStyle(pre)
        const bubble = getComputedStyle(box.closest('.bubble'))
        return {
          code: pre.textContent,
          lang: box.querySelector('.code-block__lang')?.textContent || '',
          head: !!box.querySelector('.code-block__head'),
          copy: !!box.querySelector('.code-block__head .code-block__copy'),
          font: style.fontFamily,
          white: style.whiteSpace,
          dir: getComputedStyle(box).direction,
          tinted: getComputedStyle(box).backgroundColor !== bubble.backgroundColor
        }
      })
    window.inlines = () =>
      [...document.querySelectorAll('#pane-chat ol.messages code.code')].map((el) => el.textContent)
    window.bubbleWith = (needle) =>
      [...document.querySelectorAll('#pane-chat ol.messages .bubble')].find((bubble) =>
        bubble.querySelector('.bubble__text')?.textContent.includes(needle)
      ) || null
    true
  `)
}

// The room composer as it shows: in code, the hint up, the mirror's lines and whether they lie
// as the field's (the same height and scroll), and the height of the line under it
function composerState(h) {
  return h.js((form) => {
    const element = document.querySelector(form)
    const input = element.querySelector('textarea.composer__input')
    const mirror = element.querySelector('.composer__mirror')
    const note = document.querySelector('#pane-chat .composer-note')
    const hint = note.querySelector('.composer-hint')
    return {
      code: element.classList.contains('composer--code'),
      hint:
        !hint.classList.contains('is-off') &&
        note.querySelector('.composer-note__main').classList.contains('is-off'),
      noteHeight: note.getBoundingClientRect().height,
      lines: [...mirror.children]
        .map((row) => [...row.classList].find((name) => /^cm-(fence--|code)/.test(name)) || 'text')
        .filter(Boolean),
      aligned:
        Math.abs(mirror.scrollHeight - input.scrollHeight) <= 1 &&
        Math.abs(mirror.scrollTop - input.scrollTop) <= 1
    }
  }, FORM)
}

// A draft put in the room composer, the caret at its end, the field focused
async function draft(h, text) {
  await h.focus()
  await h.type(INPUT, text)
  await select(h, INPUT, text.length, text.length)
  await h.key(INPUT, 'End')
  await h.sleep(200)
}

// A real paste into the room composer
async function paste(h, text) {
  await h.focus()
  await h.js((sel) => document.querySelector(sel).focus(), INPUT)
  await clipboard.writeText(text)
  h.win.webContents.paste()
}

function stripClosed(h) {
  return h.js(
    (form) => document.querySelector(`${form} .paste-slot`).dataset.state === 'closed',
    FORM
  )
}

// The field's text, its selection and whether it has the focus
function valueOf(h, selector) {
  return h.js((sel) => {
    const el = document.querySelector(sel)
    return {
      value: el.value,
      start: el.selectionStart,
      end: el.selectionEnd,
      focused: document.activeElement === el
    }
  }, selector)
}

// Text typed at the caret, as the keyboard puts it there
function insert(h, selector, text) {
  return h.js(
    (sel, value) => {
      const el = document.querySelector(sel)
      el.focus()
      document.execCommand('insertText', false, value)
    },
    selector,
    text
  )
}

function select(h, selector, start, end) {
  return h.js(
    (sel, from, to) => {
      const el = document.querySelector(sel)
      el.focus()
      el.setSelectionRange(from, to)
    },
    selector,
    start,
    end
  )
}

// The More button of the bubble whose text holds `text`, clicked
async function openMore(h, text) {
  await h.until(
    (wanted) => {
      const bubble = [...document.querySelectorAll('#pane-chat .bubble')].find((one) =>
        one.textContent.includes(wanted)
      )
      if (!bubble) return false
      bubble.scrollIntoView({ block: 'center' })
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      const more = document.querySelector(
        '#pane-chat .bubble-actions:not([hidden]) [aria-label="More"]'
      )
      if (!more || more.hidden) return false
      more.click()
      return true
    },
    `the More button on "${text}"`,
    { args: [text] }
  )
}

module.exports = {
  install,
  composerState,
  draft,
  paste,
  stripClosed,
  valueOf,
  insert,
  select,
  openMore
}
