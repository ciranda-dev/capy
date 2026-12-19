import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { safely } from '../../safe.js'
import { withoutBlankEnds } from './copytext.js'
import {
  draftLines,
  blockAt,
  inCodeAt,
  toggleCode,
  wrapCode,
  indentLines,
  newLine,
  leaveBlock,
  looksLikeCode
} from '../../code.js'
import { h } from './dom.js'

const mac = window.bridge?.platform === 'darwin'
export const KEYS = mac
  ? { code: '⌘E', block: '⌘⇧E', send: '⌘↩' }
  : { code: 'Ctrl E', block: 'Ctrl⇧E', send: 'Ctrl↩' }
const ARIA = mac
  ? { code: 'Meta+E', block: 'Meta+Shift+E' }
  : { code: 'Control+E', block: 'Control+Shift+E' }
const SETTLE = 120
const BLEED = 6
const METRICS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontStretch',
  'lineHeight',
  'letterSpacing',
  'wordSpacing',
  'tabSize',
  'fontVariantLigatures',
  'fontFeatureSettings',
  'fontKerning',
  'textTransform',
  'textAlign',
  'direction',
  'whiteSpace',
  'overflowWrap',
  'wordBreak',
  'paddingTop',
  'paddingBottom'
]
const SELECTING = /^(Shift|Arrow\w+|Home|End|PageUp|PageDown)$/

export function applyEdit(input, edit) {
  if (!edit) return false
  const value = input.value
  const next = value.slice(0, edit.from) + edit.text + value.slice(edit.to)
  if (input.maxLength > 0 && next.length > input.maxLength) return false
  input.focus()
  if (edit.text !== '' || edit.from !== edit.to) {
    input.setSelectionRange(edit.from, edit.to)
    let done = false
    try {
      done = document.execCommand('insertText', false, edit.text) === true
    } catch {}
    if (!done || input.value !== next) {
      input.value = next
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }
  input.setSelectionRange(edit.start, edit.end)
  return true
}

export function bindCode(
  form,
  input,
  {
    write = null,
    field = null,
    note = null,
    send = null,
    strip = false,
    bar = false,
    picking = () => form.classList.contains('composer--picking')
  } = {}
) {
  let left = null
  let pasted = null
  let pasting = null
  let codeMode = false

  const run = (edit, place) => {
    if (!applyEdit(input, edit)) return false
    if (place !== undefined) input.setSelectionRange(place, place)
    return true
  }
  const wrapped = (edit, hadSelection) =>
    run(edit, edit?.block && hadSelection && edit.after !== undefined ? edit.after : undefined)

  const inside = () => {
    const caret = input.selectionStart
    if (left && (left.value !== input.value || left.caret !== caret)) left = null
    if (left && input.selectionEnd === caret) return null
    return blockAt(input.value, caret)
  }

  const mirror = write ? h('div', { class: 'composer__mirror', 'aria-hidden': 'true' }) : null
  if (mirror) write.append(mirror)
  let drawn = null
  let starts = []
  const render = () => {
    const value = input.value
    const lines = draftLines(value)
    const code = lines.some((line) => line.kind === 'open')
    if (code !== codeMode) {
      codeMode = code
      form.classList.toggle('composer--code', code)
      input.spellcheck = !code
      if (send) {
        if (code) send.title = t('Send ({key})', { key: KEYS.send })
        else send.removeAttribute('title')
      }
    }
    if (!mirror) return
    if (value !== drawn) {
      drawn = value
      starts = lines.map((line) => line.start)
      mirror.replaceChildren(
        ...lines.map((line) =>
          h('div', { class: lineClass(line) || null }, value.slice(line.start, line.end))
        )
      )
    }
    const style = window.getComputedStyle(input)
    for (const name of METRICS) mirror.style[name] = style[name]
    const scrollbar = Math.max(0, input.offsetWidth - input.clientWidth)
    const rtl = style.direction === 'rtl'
    mirror.style.paddingLeft = parseFloat(style.paddingLeft) + BLEED + (rtl ? scrollbar : 0) + 'px'
    mirror.style.paddingRight =
      parseFloat(style.paddingRight) + BLEED + (rtl ? 0 : scrollbar) + 'px'
    mirror.scrollTop = input.scrollTop
  }
  if (mirror) {
    input.addEventListener('scroll', () => (mirror.scrollTop = input.scrollTop))
  }

  const main = note?.querySelector('.composer-note__main') || null
  const hint = note
    ? h('span', { class: 'composer-hint is-off', id: 'composer-hint', 'aria-live': 'polite' })
    : null
  const fillHint = () => {
    const key = (keys, label) => h('kbd', { 'aria-label': label }, keys)
    const dot = () => h('i', { 'aria-hidden': 'true' }, '·')
    hint.replaceChildren(
      icon('code'),
      t('In a code block'),
      dot(),
      key(KEYS.send, mac ? t('Command Enter') : t('Control Enter')),
      t('sends'),
      dot(),
      key('↩', t('Enter')),
      t('adds a line'),
      dot(),
      key('⇥', t('Tab')),
      t('indents'),
      dot(),
      key('esc', t('Escape')),
      t('leaves the block')
    )
  }
  if (hint) {
    fillHint()
    note.append(hint)
  }
  let hinting = false
  const syncCaret = () => {
    if (!hint) return
    const on = document.activeElement === input && !!inside()
    if (on === hinting) return
    hinting = on
    main?.classList.toggle('is-off', on)
    hint.classList.toggle('is-off', !on)
    if (on) {
      fillHint()
      input.setAttribute('aria-describedby', hint.id)
    } else input.removeAttribute('aria-describedby')
  }
  for (const type of ['keyup', 'mouseup', 'focus', 'blur', 'select']) {
    input.addEventListener(type, safely(syncCaret))
  }
  document.addEventListener(
    'selectionchange',
    safely(() => {
      if (document.activeElement === input) syncCaret()
    })
  )

  const formatBar = bar && field && mirror ? mountBar() : null
  function mountBar() {
    const item = (name, label, keys, aria, action) => {
      const button = h(
        'button',
        {
          type: 'button',
          class: 'btn btn--sm btn--quiet format-bar__btn',
          title: t('{label} ({key})', { label, key: keys }),
          'aria-keyshortcuts': aria
        },
        icon(name),
        label,
        h('span', { class: 'menu__hint format-bar__key', 'aria-hidden': 'true' }, keys)
      )
      button.addEventListener('mousedown', (event) => event.preventDefault())
      button.addEventListener(
        'click',
        safely(() => {
          hideBar()
          action()
        })
      )
      return button
    }
    const code = item('code', t('Code'), KEYS.code, ARIA.code, () => codeKey(false))
    const sep = h('span', { class: 'format-bar__sep', 'aria-hidden': 'true' })
    const block = item('codeBlock', t('Code block'), KEYS.block, ARIA.block, () => codeKey(true))
    const element = h(
      'div',
      { class: 'format-bar', role: 'toolbar', 'aria-label': t('Format'), hidden: true },
      code,
      sep,
      block
    )
    form.append(element)
    return { element, code, sep }
  }
  let barTimer = null
  let pressed = false
  const hideBar = () => {
    clearTimeout(barTimer)
    if (formatBar) formatBar.element.hidden = true
  }
  const selected = () =>
    document.activeElement === input && input.selectionStart !== input.selectionEnd
  const settleBar = () => {
    if (!formatBar) return
    clearTimeout(barTimer)
    if (!selected()) {
      hideBar()
      return
    }
    barTimer = setTimeout(safely(showBar), SETTLE)
  }
  function showBar() {
    if (!selected() || picking()) return
    const { element, code, sep } = formatBar
    const start = Math.min(input.selectionStart, input.selectionEnd)
    const end = Math.max(input.selectionStart, input.selectionEnd)
    const lines = input.value.slice(start, end).replace(/\n+$/, '').includes('\n')
    code.hidden = lines
    sep.hidden = lines
    element.hidden = false
    const box = form.getBoundingClientRect()
    const pill = field.getBoundingClientRect()
    const width = element.offsetWidth
    const rtl = document.documentElement.dir === 'rtl'
    const at = selectionBox(start, end)
    let x = at ? (rtl ? at.right - width : at.left) : rtl ? pill.right - 56 - width : pill.left + 56
    x = Math.max(pill.left, Math.min(x, pill.right - width))
    element.style.left = x - box.left + 'px'
    element.style.top = pill.top - box.top - 6 - element.offsetHeight + 'px'
  }
  function selectionBox(start, end) {
    let line = starts.length - 1
    while (line > 0 && starts[line] > start) line--
    const node = mirror.children[line]?.firstChild
    if (!node) return null
    const range = document.createRange()
    const from = Math.min(start - starts[line], node.length)
    const next = starts[line + 1] ?? Infinity
    range.setStart(node, from)
    range.setEnd(node, Math.min(end < next ? end - starts[line] : node.length, node.length))
    const rect = range.getClientRects()[0] || range.getBoundingClientRect()
    return rect && (rect.width || rect.height) ? rect : null
  }
  if (formatBar) {
    input.addEventListener('mousedown', () => {
      pressed = true
      hideBar()
    })
    document.addEventListener(
      'mouseup',
      safely(() => {
        if (!pressed) return
        pressed = false
        settleBar()
      })
    )
    input.addEventListener(
      'keyup',
      safely((event) => {
        const all = (event.metaKey || event.ctrlKey) && String(event.key).toLowerCase() === 'a'
        if (SELECTING.test(event.key) || all) settleBar()
        else if (!selected()) hideBar()
      })
    )
    input.addEventListener('blur', hideBar)
    window.addEventListener('resize', hideBar)
  }

  const offer = strip && field ? mountStrip() : null
  function mountStrip() {
    const accept = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--sm paste-bar__btn',
        'aria-keyshortcuts': ARIA.block
      },
      t('Paste as code')
    )
    const dismiss = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--sm btn--icon btn--quiet paste-bar__cancel',
        'aria-label': t('Keep as text'),
        title: t('Keep as text')
      },
      icon('x')
    )
    const text = h('span', { class: 'paste-bar__text' })
    const element = h(
      'div',
      { class: 'paste-slot', 'aria-live': 'polite', dataset: { state: 'closed' } },
      h(
        'div',
        { class: 'paste-slot__inner' },
        h(
          'div',
          { class: 'paste-bar', role: 'group', 'aria-label': t('Pasted text') },
          h('span', { class: 'paste-bar__icon', 'aria-hidden': 'true' }, icon('code')),
          text,
          accept,
          h('span', { class: 'paste-bar__key', 'aria-hidden': 'true' }, KEYS.block),
          dismiss
        )
      )
    )
    field.before(element)
    for (const control of [accept, dismiss]) {
      control.addEventListener('mousedown', (event) => event.preventDefault())
    }
    accept.addEventListener('click', safely(pasteAsCode))
    dismiss.addEventListener(
      'click',
      safely(() => {
        closeStrip()
        input.focus()
      })
    )
    const say = () =>
      text.replaceChildren(
        h('b', {}, t('Looks like code.')),
        ' ',
        t('Keep its lines and spaces as they are?')
      )
    return { element, say }
  }
  const closeStrip = () => {
    pasted = null
    if (offer) offer.element.dataset.state = 'closed'
  }
  const openStrip = (range) => {
    pasted = range
    offer.say()
    offer.element.dataset.state = 'open'
  }
  function pasteAsCode() {
    const shown = pasted
    closeStrip()
    if (!shown || input.value.slice(shown.start, shown.end) !== shown.text) {
      input.focus()
      return
    }
    const edit = wrapCode(input.value, shown.start, shown.end, { block: true })
    run(edit, edit.after)
  }
  input.addEventListener(
    'paste',
    safely((event) => {
      closeStrip()
      pasting = null
      const data = event.clipboardData
      if (data?.files?.length) return
      const raw = (data?.getData('text/plain') || '').replace(/\r\n?/g, '\n')
      const start = Math.min(input.selectionStart, input.selectionEnd)
      const end = Math.max(input.selectionStart, input.selectionEnd)
      if (inCodeAt(input.value, start)) return
      const text = withoutBlankEnds(raw)
      if (offer && looksLikeCode(text)) pasting = { start, text }
      if (text === raw || text === '') return
      event.preventDefault()
      if (pasting) pasting.typed = true
      applyEdit(input, {
        from: start,
        to: end,
        text,
        start: start + text.length,
        end: start + text.length
      })
    })
  )
  if (offer) form.addEventListener('submit', closeStrip, true)

  input.addEventListener(
    'input',
    safely((event) => {
      left = null
      hideBar()
      const came = pasting
      pasting = null
      if (came && (event.inputType === 'insertFromPaste' || came.typed)) {
        const end = came.start + came.text.length
        if (input.value.slice(came.start, end) === came.text) {
          openStrip({ start: came.start, end, text: came.text })
        }
      } else if (pasted) closeStrip()
      render()
      syncCaret()
    })
  )

  function codeKey(block) {
    const start = input.selectionStart
    const end = input.selectionEnd
    wrapped(toggleCode(input.value, start, end, { block }), start !== end)
    input.focus()
  }
  function insertBlock() {
    const caret = input.selectionEnd
    if (blockAt(input.value, caret)) {
      input.focus()
      return
    }
    wrapped(wrapCode(input.value, caret, caret, { block: true }), false)
  }
  const keyOf = (event) => {
    const { value, selectionStart: start, selectionEnd: end } = input
    const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
    const e = String(event.key).toLowerCase() === 'e' || (mac && event.code === 'KeyE')
    if (mod && e && !event.altKey) {
      if (!event.shiftKey) return () => codeKey(false)
      return () => (pasted ? pasteAsCode() : codeKey(true))
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return null
    if (event.key === 'Escape') {
      if (picking()) return null
      if (formatBar && !formatBar.element.hidden) return hideBar
      if (pasted) return closeStrip
      const out = inside() ? leaveBlock(value, start) : null
      if (!out) return null
      return () => {
        run(out)
        if (out.on) left = { value: input.value, caret: out.start }
        syncCaret()
      }
    }
    if (event.key === '`' && start !== end) {
      return () => wrapped(wrapCode(value, start, end, { lines: true }), true)
    }
    if ((event.key !== 'Tab' && event.key !== 'Enter') || !inside()) return null
    if (event.key === 'Tab') {
      return () => run(indentLines(value, start, end, { out: event.shiftKey }))
    }
    if (event.shiftKey) return null
    return () => run(newLine(value, start, end))
  }
  form.addEventListener(
    'keydown',
    safely((event) => {
      if (event.target !== input || event.defaultPrevented || event.isComposing) return
      const action = keyOf(event)
      if (!action) return
      event.preventDefault()
      event.stopPropagation()
      action()
    }),
    true
  )

  const reset = () => {
    left = null
    pasting = null
    closeStrip()
    hideBar()
    render()
    syncCaret()
  }
  render()
  return {
    reset,
    sync() {
      render()
      syncCaret()
    },
    insertBlock,
    isCode: () => codeMode
  }
}

function lineClass(line) {
  const last = line.last ? ' is-last' : ''
  if (line.kind === 'open') return 'cm-fence cm-fence--open' + last
  if (line.kind === 'close') return 'cm-fence cm-fence--close'
  if (line.kind === 'code') return 'cm-code' + last
  return ''
}
