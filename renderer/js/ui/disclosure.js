// A section the user opens: a summary button over a body, closed by default (the rare rows of a
// form, a card that is about something not running yet). The button says whether it is open
// (aria-expanded), the body is hidden while closed, and the height animates only when the
// computer allows motion (base.css, .disclosure). What sits under it moves only when the user
// clicks it, never by itself.
//
// disclosure({ summary, body, open, className, extra, onToggle }) returns
// { element, body, open(), close(), toggle(), isOpen() }. `summary` is a string or a node,
// `extra` a node at the summary row's end (a Start button), `body` the nodes to hide.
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
