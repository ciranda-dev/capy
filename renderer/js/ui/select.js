import { icon } from './icons.js'

let opened = null
let counter = 0

const TYPED_MS = 800
const MARGIN = 8
const GAP = 6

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
  let active = -1
  let typed = ''
  let typedAt = 0

  function setOptions(next) {
    list = (next || []).map((entry) => ({
      value: String(entry?.value ?? ''),
      label: String(entry?.label ?? ''),
      icon: entry?.icon || null,
      flag: entry?.flag || null,
      lang: entry?.lang ? String(entry.lang) : ''
    }))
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
      row.addEventListener('mousemove', () => {
        if (active === index) return
        active = index
        mark(false)
      })
      return row
    })
  }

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
    opened?.()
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
    typed = ''
    button.setAttribute('aria-expanded', 'false')
    button.removeAttribute('aria-controls')
    button.removeAttribute('aria-activedescendant')
    if (opened === close) opened = null
    if (focus) button.focus()
  }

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

  function onKey(event) {
    const key = event.key
    if (box && !button.isConnected) {
      close()
      return
    }
    if (key === 'Escape') {
      if (!box) return
      event.preventDefault()
      event.stopPropagation()
      close({ focus: true })
      return
    }
    if (key === 'Tab') {
      close()
      return
    }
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
    const typing = typed !== '' && performance.now() - typedAt <= TYPED_MS
    if (key === 'Enter' || (key === ' ' && !typing)) {
      if (!box) return
      event.preventDefault()
      if (active >= 0) pick(list[active].value)
      return
    }
    if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      event.stopPropagation()
      type(key)
    }
  }

  function type(char) {
    const now = performance.now()
    typed = now - typedAt > TYPED_MS ? char : typed + char
    typedAt = now
    if (!box) open()
    const found = find(typed)
    if (found < 0) return
    active = found
    mark()
  }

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

  const onScroll = (event) => {
    if (!box || box.contains(event.target)) return
    const anchor = button.getBoundingClientRect()
    if (!button.isConnected || anchor.bottom < 0 || anchor.top > window.innerHeight) close()
    else place()
  }

  const onResize = () => close()

  button.addEventListener('blur', () => close())

  button.addEventListener('click', () => {
    if (box) close({ focus: true })
    else open()
  })

  button.addEventListener('keydown', (event) => {
    if (box) return
    onKey(event)
  })

  setOptions(options)
  const wanted = String(value ?? '')
  if (list.some((entry) => entry.value === wanted)) current = wanted
  paint()
  return button
}
