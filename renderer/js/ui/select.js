// Capy's own select. The closed box is the one the views ask for in className (.input.input--select, with the view's own
// class for its width; its value and chevron are .input__value and .input__chevron); the list under it is the app's own menu
// (.menu), where every system would draw its own. It draws over what's below it and never moves it, opens upward when there's
// no room below, and follows the ARIA listbox pattern: the arrows, Home and End, type-ahead, Enter and Escape, with the focus
// back on the button.
// The button keeps a select's `value` and fires `change` when the pick changes, so the code that reads them goes on working,
// and `pick` on every pick, the one already picked too. Its options are [{ value, label, icon?, flag?, lang? }]: the icon is an
// icon name, an element or a function that makes one (a member's avatar), the flag a short text before the label, and lang the
// language the label is in, set on its option and on the box while it shows it.
import { icon } from './icons.js'

let opened = null // the select whose list is open, if any
let counter = 0

const TYPED_MS = 800 // how long a typed letter waits for the next one
const MARGIN = 8 // the gap to the window's edge
const GAP = 6 // the gap between the box and the list

export function select({ label = '', options = [], value = '', className = '', id = '' } = {}) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = ('capy-select__button ' + className).trim()
  button.setAttribute('role', 'combobox')
  button.setAttribute('aria-haspopup', 'listbox')
  button.setAttribute('aria-expanded', 'false')
  if (label) button.setAttribute('aria-label', label)
  if (id) button.id = id

  const text = document.createElement('span')
  text.className = 'capy-select__value input__value'
  const chevron = icon('chevronDown')
  chevron.classList.add('capy-select__chevron', 'input__chevron')

  let list = []
  let current = ''
  let box = null
  let active = -1 // the option the keyboard is on
  let typed = '' // what was typed, for the type-ahead
  let typedAt = 0

  function setOptions(next) {
    list = (next || []).map((entry) => ({
      value: String(entry?.value ?? ''),
      label: String(entry?.label ?? ''),
      icon: entry?.icon || null,
      flag: entry?.flag || null,
      lang: entry?.lang ? String(entry.lang) : ''
    }))
    // As a select does: with no pick that is still there, the first option is the one shown
    if (!list.some((entry) => entry.value === current)) current = list[0]?.value ?? ''
    paint()
    refill()
  }

  function paint() {
    const entry = list.find((option) => option.value === current)
    text.textContent = entry ? entry.label : ''
    if (entry?.lang) text.setAttribute('lang', entry.lang)
    else text.removeAttribute('lang')
    const children = []
    if (entry?.icon) children.push(markOf(entry.icon))
    children.push(text, chevron)
    button.replaceChildren(...children)
  }

  function markOf(mark) {
    if (typeof mark === 'string') return icon(mark)
    if (typeof mark === 'function') return mark()
    return mark
  }

  Object.defineProperty(button, 'value', {
    configurable: true,
    get: () => current,
    set: (next) => {
      const wanted = String(next ?? '')
      current = list.some((entry) => entry.value === wanted) ? wanted : ''
      paint()
      refill()
    }
  })

  Object.defineProperty(button, 'options', {
    configurable: true,
    get: () => list.map((entry) => ({ value: entry.value, label: entry.label }))
  })

  button.setOptions = setOptions

  function build() {
    const element = document.createElement('div')
    element.className = 'menu capy-select__list'
    element.id = 'capy-select-' + ++counter
    element.setAttribute('role', 'listbox')
    if (label) element.setAttribute('aria-label', label)
    // The list takes no focus of its own: the button keeps it, and the keys go there
    element.addEventListener('mousedown', (event) => event.preventDefault())
    element.replaceChildren(...rows(element.id))
    return element
  }

  function rows(prefix) {
    return list.map((entry, index) => {
      const row = document.createElement('div')
      row.className = 'menu__item capy-select__option'
      row.setAttribute('role', 'option')
      row.id = prefix + '-' + index
      row.dataset.value = entry.value
      if (entry.lang) row.setAttribute('lang', entry.lang)
      row.setAttribute('aria-selected', String(entry.value === current))
      if (entry.icon) row.append(markOf(entry.icon))
      if (entry.flag) {
        const flag = document.createElement('span')
        flag.className = 'capy-select__flag'
        flag.textContent = entry.flag
        row.append(flag)
      }
      const name = document.createElement('span')
      name.className = 'menu__label capy-select__option-label'
      name.textContent = entry.label
      const check = document.createElement('span')
      check.className = 'menu__tick capy-select__check'
      if (entry.value === current) check.append(icon('check'))
      row.append(name, check)
      row.addEventListener('click', () => pick(entry.value))
      // The pointer moves the highlight too, so there is one at a time
      row.addEventListener('mousemove', () => {
        if (active === index) return
        active = index
        mark(false)
      })
      return row
    })
  }

  // The options or the value changed under an open list
  function refill() {
    if (!box) return
    box.replaceChildren(...rows(box.id))
    active = Math.min(active, list.length - 1)
    place()
    mark()
  }

  function open() {
    if (box) return
    if (button.disabled) return
    opened?.() // only one list at a time
    box = build()
    document.body.append(box)
    button.setAttribute('aria-expanded', 'true')
    button.setAttribute('aria-controls', box.id)
    active = list.findIndex((entry) => entry.value === current)
    if (active < 0) active = list.length ? 0 : -1
    place()
    mark()
    opened = close
    document.addEventListener('mousedown', onPress, true)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onResize)
  }

  function close({ focus = false } = {}) {
    if (!box) return
    document.removeEventListener('mousedown', onPress, true)
    document.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('resize', onResize)
    box.remove()
    box = null
    typed = '' // the type-ahead starts again with the next list
    button.setAttribute('aria-expanded', 'false')
    button.removeAttribute('aria-controls')
    button.removeAttribute('aria-activedescendant')
    if (opened === close) opened = null
    if (focus) button.focus()
  }

  // Under the box, or over it when there's no room below (and always inside the window)
  function place() {
    const anchor = button.getBoundingClientRect()
    const width = Math.min(
      Math.max(220, Math.min(360, anchor.width)),
      window.innerWidth - MARGIN * 2
    )
    box.style.width = width + 'px'
    const height = box.offsetHeight
    let top = anchor.bottom + GAP
    if (top + height > window.innerHeight - MARGIN && anchor.top - GAP - height > MARGIN) {
      top = anchor.top - GAP - height
    }
    top = Math.max(MARGIN, Math.min(top, window.innerHeight - height - MARGIN))
    const left = Math.max(MARGIN, Math.min(anchor.left, window.innerWidth - width - MARGIN))
    box.style.top = top + 'px'
    box.style.left = left + 'px'
  }

  // The highlighted option, which the button names for a screen reader; `scroll` keeps it in
  // view (the keys do, the pointer doesn't need to)
  function mark(scroll = true) {
    const options = box ? [...box.children] : []
    options.forEach((row, index) => row.classList.toggle('is-active', index === active))
    if (active < 0 || !options[active]) {
      button.removeAttribute('aria-activedescendant')
      return
    }
    button.setAttribute('aria-activedescendant', options[active].id)
    if (scroll) options[active].scrollIntoView?.({ block: 'nearest' })
  }

  function move(delta) {
    if (!list.length) return
    active = (active + delta + list.length) % list.length
  }

  function pick(value) {
    const changed = value !== current
    close()
    if (changed) {
      current = value
      paint()
      button.dispatchEvent(new Event('change', { bubbles: true }))
    }
    button.focus()
    button.dispatchEvent(new Event('pick'))
  }

  // The window's listener is on only while the list is open, and the button's own is on the
  // button, so every key here is the select's

  function onKey(event) {
    const key = event.key
    // The box left the page (its view was drawn again) with the list open: let go of the keys
    if (box && !button.isConnected) {
      close()
      return
    }
    if (key === 'Escape') {
      if (!box) return
      event.preventDefault()
      event.stopPropagation() // the list alone closes, not the dialog it opened from
      close({ focus: true })
      return
    }
    if (key === 'Tab') {
      close()
      return
    }
    // Open, every key that is a select's is only the select's: not the dialog's or the app's
    if (box) event.stopPropagation()
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault()
      if (!box) {
        open()
        active = list.findIndex((entry) => entry.value === current)
        if (active < 0) active = key === 'ArrowDown' ? 0 : list.length - 1
      } else {
        move(key === 'ArrowDown' ? 1 : -1)
      }
      mark()
      return
    }
    if (key === 'Home' || key === 'End') {
      if (!box) return
      event.preventDefault()
      active = key === 'Home' ? 0 : list.length - 1
      mark()
      return
    }
    if (key === 'PageDown' || key === 'PageUp') {
      if (!box || !list.length) return
      event.preventDefault()
      active = Math.max(0, Math.min(list.length - 1, active + (key === 'PageDown' ? 8 : -8)))
      mark()
      return
    }
    // A space in the middle of typing a name is a letter, not a pick
    const typing = typed !== '' && Date.now() - typedAt <= TYPED_MS
    if (key === 'Enter' || (key === ' ' && !typing)) {
      if (!box) return // the button's own click opens the list
      event.preventDefault()
      if (active >= 0) pick(list[active].value)
      return
    }
    if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      event.stopPropagation() // the letters are the select's, not a shortcut's
      type(key)
    }
  }

  // Type-ahead: the letters go to the option that starts with them
  function type(char) {
    const now = Date.now()
    typed = now - typedAt > TYPED_MS ? char : typed + char
    typedAt = now
    if (!box) open()
    const found = find(typed)
    if (found < 0) return
    active = found
    mark()
  }

  // The same letter again moves on to the next option with it (a, a, a); a word ("po") looks
  // from the highlighted option itself, so the one it is on isn't skipped
  function find(prefix) {
    const folded = fold(prefix)
    const again = folded.length > 1 && [...folded].every((char) => char === folded[0])
    const needle = again ? folded[0] : folded
    if (!needle || !list.length) return -1
    for (let step = again || folded.length === 1 ? 1 : 0; step < list.length + 1; step++) {
      const index = (active + step) % list.length
      if (fold(list[index].label).startsWith(needle)) return index
    }
    return -1
  }

  function fold(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
  }

  const onPress = (event) => {
    const target = event.target
    if (target === button || button.contains(target)) return
    if (box && box.contains(target)) return
    close()
  }

  // The page scrolled under it: the list follows the box, and goes when the box has gone out
  // of the window. The list's own scrolling is its own
  const onScroll = (event) => {
    if (!box || box.contains(event.target)) return
    const anchor = button.getBoundingClientRect()
    if (!button.isConnected || anchor.bottom < 0 || anchor.top > window.innerHeight) close()
    else place()
  }

  // A window of another size has no use for a list placed for the old one
  const onResize = () => close()

  // Focus leaving the box (another window, a click into a field) closes the list too
  button.addEventListener('blur', () => close())

  button.addEventListener('click', () => {
    if (box) close({ focus: true })
    else open()
  })

  // The keys of the closed box: the arrows open the list, the letters jump in it
  button.addEventListener('keydown', (event) => {
    if (box) return // the open list has its own, on the window
    onKey(event)
  })

  setOptions(options)
  const wanted = String(value ?? '')
  if (list.some((entry) => entry.value === wanted)) current = wanted
  paint()
  return button
}
