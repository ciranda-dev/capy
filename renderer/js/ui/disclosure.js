import { icon } from './icons.js'

let next = 0

export function disclosure({
  summary,
  body = [],
  open = false,
  className = '',
  extra = null,
  onToggle = null
} = {}) {
  const id = 'disclosure-' + ++next
  const element = document.createElement('div')
  element.className = ['disclosure', className].filter(Boolean).join(' ')

  const head = document.createElement('div')
  head.className = 'disclosure__head'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'disclosure__summary'
  button.setAttribute('aria-controls', id)
  const label = document.createElement('span')
  label.className = 'disclosure__label'
  if (typeof summary === 'string') label.textContent = summary
  else if (summary) label.append(summary)
  button.append(label, icon('chevronDown'))
  head.append(button)
  if (extra) {
    const end = document.createElement('div')
    end.className = 'disclosure__extra'
    end.append(extra)
    head.append(end)
  }

  const content = document.createElement('div')
  content.className = 'disclosure__body'
  content.id = id
  const inner = document.createElement('div')
  inner.className = 'disclosure__inner'
  inner.append(...[].concat(body).filter(Boolean))
  content.append(inner)
  element.append(head, content)

  let isOpen = false
  const set = (value, { quiet = false } = {}) => {
    isOpen = !!value
    element.classList.toggle('is-open', isOpen)
    button.setAttribute('aria-expanded', String(isOpen))
    content.inert = !isOpen
    if (!quiet && onToggle) onToggle(isOpen)
  }
  set(open, { quiet: true })
  button.addEventListener('click', () => set(!isOpen))

  return {
    element,
    body: inner,
    button,
    open: () => set(true),
    close: () => set(false),
    toggle: () => set(!isOpen),
    isOpen: () => isOpen
  }
}
