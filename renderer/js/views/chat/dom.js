// Small DOM helpers for the chat. Text always goes in as textContent, so nothing a peer
// writes can become HTML.
import { icon } from '../../ui/icons.js'
import { avatar } from '../../ui/avatar.js'
import { t } from '../../i18n.js'

// h('button', { class: 'x', type: 'button', onclick: fn, 'aria-label': 'y' }, child, 'text')
export function h(tag, attrs = {}, ...children) {
  const element = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue
    if (key === 'class') element.className = value
    else if (key === 'dataset') Object.assign(element.dataset, value)
    else if (key === 'style') Object.assign(element.style, value)
    else if (key.startsWith('on')) element.addEventListener(key.slice(2), value)
    else if (value === true) element.setAttribute(key, '')
    else element.setAttribute(key, value)
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue
    element.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return element
}

// An icon alone: a quiet square by default (a panel's Close, a row's More); pass a class for another variant, e.g. 'btn btn--icon' for the header's
export function iconButton(name, label, attrs = {}) {
  return h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--quiet',
      'aria-label': label,
      title: label,
      ...attrs
    },
    icon(name)
  )
}

// An avatar with dark ink matched to its look (dark green on mint…)
export function personAvatar({
  key,
  photo,
  name,
  look,
  seed,
  size,
  online,
  dark,
  status,
  zoom,
  kind
}) {
  const element = avatar({ key, photo, name, look, seed, size, online, dark, status, zoom, kind })
  const index = getComputedLook(element)
  if (index !== null) element.dataset.look = index
  return element
}

function getComputedLook(element) {
  const match = /--look-(\d)/.exec(element.style.getPropertyValue('--avatar-bg'))
  return match ? match[1] : null
}

// A muted speaker, for muted rooms (not in the shared icon set)
export function mutedIcon() {
  const template = document.createElement('template')
  template.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${t('Muted|room')}"><path d="M11 5L6 9H3v6h3l5 4zM16 9l5 6M21 9l-5 6" /></svg>`
  return template.content.firstElementChild
}
