// The window says a field's limit before it is reached. Near the end of a field's
// limit a line says how much is left, past it the line says how much is over, and the field's
// form doesn't send it until it fits: nothing is cut, the text stays as typed until the person
// shortens it, and what is sent is never what the worker or another device's apply would refuse
// (the numbers are the worker's: ../limits.js). The line has its place before it says anything
// (.limit-note keeps one line's height), so saying it moves nothing on the screen.
import { t } from '../i18n.js'
import { measure } from '../limits.js'

// A one-line field takes a little past its limit (a tenth of it, at least this), so a paste a
// little too long stays whole and says how much is over instead of being cut at the limit
const SLACK = 8
// The line shows what is left from a tenth of the limit before its end (at least this many)
const NEAR = 5

let notes = 0

// What `text` is under `limit` (a TEXT entry): { left, over, near }, near once the line shows
export function limitState(text, limit) {
  const { left, over } = measure(text, limit)
  return { left, over, near: over > 0 || left <= Math.max(NEAR, Math.ceil(limit.max / 10)) }
}

// The line for `text` under `limit`: what is left near the end, how much is over past it, or ''
export function limitLine(text, limit) {
  const { left, over, near } = limitState(text, limit)
  if (over > 0) return t('Too long: {count} over the limit', { count: over })
  return near ? t('{count} left', { count: left }) : ''
}

// The most a field takes as typed: its limit and a little more for a one-line field, nothing for
// a field of lines (a textarea), which says how much is over however much was pasted
export function maxLengthOf(limit) {
  const most = limit.units ?? limit.max
  return most + Math.max(SLACK, Math.ceil(most / 10))
}

// Holds fields to their limits and says it in `note`: an element of the page where the line goes
// (it gets the class limit-note), or null for a line of its own right after the first field.
// Several fields may share one note (a poll's options): the first that is over says so, else the
// one being typed in says what is left. watch(input, limit) adds a field; ok() says whether every
// field fits, which its form checks before it sends; paint() says it again after code set a value.
// A field that is saved as it is typed (a call's shared notes) is watched with { hard: true }: it
// takes no more than its limit, and a paste or a drop that wouldn't fit doesn't go in at all,
// the line saying by how much it was over, so nothing is cut and nothing too long is ever saved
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
      // aria-invalid while it's over, taken off only if this set it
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
      input.maxLength = limit.max // a field counted in units: what it takes, never more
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

  // Whether `input` (or every field, with none) fits its limit
  function ok(input = null) {
    return fields.every(
      (field) =>
        (input && field.input !== input) || measure(field.input.value, field.limit).over === 0
    )
  }

  // A field no longer here (a row of a list that went away)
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

// One field and its own line: limitNote(note).watch(input, limit), as a shorthand
export function limitField(input, limit, note = null) {
  const held = limitNote(note)
  held.watch(input, limit)
  return held
}

// A field edited in place (a task's title in its row, a file's name in the tree), which has no
// line of its own: `input` in a .limit-wrap whose line floats under it, over what is below, so
// opening the editor or saying the limit moves nothing. { wrap, held }: put `wrap` where the input
// would go
export function limitWrap(input, limit) {
  const wrap = document.createElement('span')
  wrap.className = 'limit-wrap'
  const note = document.createElement('span')
  wrap.append(input, note)
  return { wrap, held: limitField(input, limit, note) }
}
