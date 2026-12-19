import { icon } from '../../ui/icons.js'
import { t, liveWords } from '../../i18n.js'

export const REACTIONS = liveWords(() => [
  ['👍', t('Thumbs up')],
  ['👏', t('Clap')],
  ['😂', t('Laugh')],
  ['❤️', t('Love')],
  ['🎉', t('Celebrate')],
  ['😮', t('Surprised')],
  ['🤔', t('Thinking')]
])
const KNOWN = new Set([...REACTIONS.map(([emoji]) => emoji), '🙌', '💯', '🔥'])
const SEND = 8
const SEND_WINDOW = 2000
const FLOATING = 24
const FLOAT_FOR = 2600

const sent = []

export function isReaction(emoji) {
  return KNOWN.has(emoji)
}

export function canReact(now = performance.now()) {
  while (sent.length && now - sent[0] >= SEND_WINDOW) sent.shift()
  if (sent.length >= SEND) return false
  sent.push(now)
  return true
}

export function openReactions(anchor, { hand, onReact, onHand, onClose }) {
  document.querySelector('.call-react')?.remove()
  const bar = el('div', 'call-react')
  bar.setAttribute('role', 'menu')
  bar.setAttribute('aria-label', t('Reactions'))
  for (const [emoji, name] of REACTIONS) {
    const button = el('button', 'call-react__emoji', emoji)
    button.type = 'button'
    button.setAttribute('role', 'menuitem')
    button.setAttribute('aria-label', t('React with {reaction}', { reaction: name.toLowerCase() }))
    button.title = name
    button.addEventListener('click', () => {
      if (!onReact(emoji)) {
        button.classList.remove('is-held')
        void button.offsetWidth
        button.classList.add('is-held')
      }
    })
    bar.append(button)
  }
  const raise = el('button', 'btn btn--pill call-react__hand' + (hand ? ' is-on' : ''))
  raise.type = 'button'
  raise.setAttribute('role', 'menuitemcheckbox')
  raise.setAttribute('aria-checked', String(hand))
  raise.append(icon('hand'), document.createTextNode(hand ? t('Lower hand') : t('Raise hand')))
  raise.addEventListener('click', () => {
    close()
    onHand(!hand)
    anchor.focus()
  })
  bar.append(el('span', 'call-react__rule'), raise)
  document.body.append(bar)

  const box = anchor.getBoundingClientRect()
  const left = box.left + box.width / 2 - bar.offsetWidth / 2
  bar.style.left = Math.max(8, Math.min(left, window.innerWidth - bar.offsetWidth - 8)) + 'px'
  bar.style.top = Math.max(8, box.top - bar.offsetHeight - 12) + 'px'
  anchor.setAttribute('aria-expanded', 'true')
  bar.querySelector('button')?.focus()

  const onKey = (event) => {
    if (event.key !== 'Escape') return
    close()
    anchor.focus()
  }
  const onClick = (event) => {
    if (!bar.contains(event.target) && !anchor.contains(event.target)) close()
  }
  function close() {
    if (!bar.isConnected) return
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('click', onClick)
    anchor.setAttribute('aria-expanded', 'false')
    bar.remove()
    onClose?.()
  }
  document.addEventListener('keydown', onKey)
  setTimeout(() => document.addEventListener('click', onClick), 0)
  return close
}

export function createFloats() {
  const element = el('div', 'call-floats')
  element.setAttribute('aria-hidden', 'true')

  function float(tile, emoji, name) {
    if (!isReaction(emoji) || element.childElementCount >= FLOATING) return
    const layer = element.getBoundingClientRect()
    const box = tile?.isConnected ? tile.getBoundingClientRect() : null
    const x = box
      ? box.left - layer.left + box.width * (0.25 + Math.random() * 0.5)
      : layer.width * (0.3 + Math.random() * 0.4)
    const y = box ? box.bottom - layer.top - 28 : layer.height - 150
    const item = el('div', 'call-float')
    item.style.setProperty('--x', Math.round(x) + 'px')
    item.style.setProperty('--y', Math.round(y) + 'px')
    item.style.setProperty('--drift', Math.round((Math.random() - 0.5) * 60) + 'px')
    item.append(el('span', 'call-float__emoji', emoji), el('span', 'call-float__who', name))
    element.append(item)
    setTimeout(() => item.remove(), FLOAT_FOR + 100)
  }

  return { element, float }
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
