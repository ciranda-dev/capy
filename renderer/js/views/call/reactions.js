// The reactions button opens a bar above it: seven emoji and Raise hand. A reaction floats up from the sender's tile for everyone in the call; it goes over presence and isn't kept. What the others' apps send is cut in the worker (eight call events in two seconds from one person) and again here, by what can float at once
import { icon } from '../../ui/icons.js'
import { t, liveWords } from '../../i18n.js'

// The bar's reactions; the worker (rules.js) also passes 🙌 💯 🔥 from other apps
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
const SEND = 8 // reactions you can send in SEND_WINDOW: as many as the others' apps take
const SEND_WINDOW = 2000
const FLOATING = 24 // at most this many float at once; more from a flood are dropped
const FLOAT_FOR = 2600 // ms, as the animation in incall-reactions.css

const sent = []

export function isReaction(emoji) {
  return KNOWN.has(emoji)
}

// Whether you can send another reaction now, counting it if so
export function canReact(now = Date.now()) {
  while (sent.length && now - sent[0] >= SEND_WINDOW) sent.shift()
  if (sent.length >= SEND) return false
  sent.push(now)
  return true
}

// The bar above the button. hand: your hand is up; onReact(emoji) says whether it went (false
// shakes the button); onClose() however it closes. Returns close()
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
        void button.offsetWidth // the shake starts again
        button.classList.add('is-held')
      }
    })
    bar.append(button)
  }
  // a pill of the standard, lit while your hand is up; its word says which way it goes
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

// The layer reactions float on: one element over the whole call, kept across its redraws
export function createFloats() {
  const element = el('div', 'call-floats')
  element.setAttribute('aria-hidden', 'true')

  // An emoji rising from a tile (its element, or null for the bottom of the stage), with
  // whose it is under it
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
