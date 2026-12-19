import { t } from '../i18n.js'
import { measure } from '../limits.js'

const SLACK = 8
const NEAR = 5

let notes = 0

export function limitState(text, limit) {
  const { left, over } = measure(text, limit)
  return { left, over, near: over > 0 || left <= Math.max(NEAR, Math.ceil(limit.max / 10)) }
}

export function limitLine(text, limit) {
  const { left, over, near } = limitState(text, limit)
  if (over > 0) return t('Too long: {count} over the limit', { count: over })
  return near ? t('{count} left', { count: left }) : ''
}

export function maxLengthOf(limit) {
  const most = limit.units ?? limit.max
  return most + Math.max(SLACK, Math.ceil(most / 10))
}

export function limitNote(note = null) {
  const fields = []
  let element = note

  const make = (after) => {
    element = document.createElement('span')
    after.after(element)
  }
  const ready = () => {
    element.classList.add('limit-note')
    if (!element.id) element.id = 'limit-note-' + ++notes
    element.setAttribute('aria-live', 'polite')
  }
  if (element) ready()

  function paint() {
    if (!element) return
    let shown = null
    for (const field of fields) {
      const { over } = measure(field.input.value, field.limit)
      if (over > 0 && !field.invalid) field.input.setAttribute('aria-invalid', 'true')
      if (over === 0 && field.invalid) field.input.removeAttribute('aria-invalid')
      field.invalid = over > 0
      if (over > 0 && !shown) shown = { field, over: true }
    }
    const refused = fields.find((field) => field.refused > 0)
    if (!shown && refused) shown = { field: refused, over: true, by: refused.refused }
    if (!shown) {
      const typing = fields.find((field) => field.input === document.activeElement)
      if (typing) shown = { field: typing, over: false }
    }
    const text = !shown
      ? ''
      : shown.by
        ? t('Too long: {count} over the limit', { count: shown.by })
        : limitLine(shown.field.input.value, shown.field.limit)
    if (element.textContent !== text) element.textContent = text
    element.classList.toggle('is-over', !!shown?.over)
    element.classList.toggle('is-near', text !== '' && !shown?.over)
  }

  function watch(input, limit, { hard = false } = {}) {
    if (!input || !limit) return input
    if (!element) {
      make(input)
      ready()
    }
    const field = { input, limit, invalid: false, refused: 0 }
    fields.push(field)
    if (hard) {
      input.maxLength = limit.max
      const refuse = (event, added) => {
        const start = input.selectionStart ?? input.value.length
        const end = input.selectionEnd ?? start
        const next = input.value.slice(0, start) + added + input.value.slice(end)
        const { over } = measure(next, limit)
        if (over === 0) return
        event.preventDefault()
        field.refused = over
        paint()
      }
      input.addEventListener('paste', (event) => {
        refuse(event, event.clipboardData?.getData('text/plain') || '')
      })
      input.addEventListener('drop', (event) => {
        refuse(event, event.dataTransfer?.getData('text/plain') || '')
      })
      input.addEventListener('input', () => (field.refused = 0), { capture: true })
      input.addEventListener('blur', () => (field.refused = 0), { capture: true })
    } else if (input.tagName === 'TEXTAREA') input.removeAttribute('maxlength')
    else input.maxLength = maxLengthOf(limit)
    const described = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)
    if (!described.includes(element.id)) {
      input.setAttribute('aria-describedby', [...described, element.id].join(' '))
    }
    input.addEventListener('input', paint)
    input.addEventListener('focus', paint)
    input.addEventListener('blur', paint)
    paint()
    return input
  }

  function ok(input = null) {
    return fields.every(
      (field) =>
        (input && field.input !== input) || measure(field.input.value, field.limit).over === 0
    )
  }

  function forget(input) {
    const at = fields.findIndex((field) => field.input === input)
    if (at !== -1) fields.splice(at, 1)
    paint()
  }

  return {
    get note() {
      return element
    },
    watch,
    ok,
    paint,
    forget
  }
}

export function limitField(input, limit, note = null) {
  const held = limitNote(note)
  held.watch(input, limit)
  return held
}

export function limitWrap(input, limit) {
  const wrap = document.createElement('span')
  wrap.className = 'limit-wrap'
  const note = document.createElement('span')
  wrap.append(input, note)
  return { wrap, held: limitField(input, limit, note) }
}
