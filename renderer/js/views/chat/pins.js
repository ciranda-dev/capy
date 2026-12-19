// The pinned bar under the room header: the pin icon, "Pinned", one line of
// the pinned message and its author. With several pins it says "1 of N"; clicking it jumps
// to the message shown and then moves on to the next pin, like Telegram. × unpins the one
// shown, for everyone in the room.
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'
import { nameOf } from './state.js'
import { listOf, numberOf, report, safely, textOf } from '../../safe.js'
import { plainText } from '../../code.js'
import { lineNodes } from './codeblock.js'

let ui = null
let room = null
let jumpTo = null

// callbacks: { jumpTo(messageId) }: scroll the room to a message and highlight it
export function mountPins(bar, callbacks) {
  jumpTo = callbacks.jumpTo
  const label = h('span', { class: 'pinned__label' }, t('Pinned'))
  const text = h('span', { class: 'pinned__text' })
  const author = h('span', { class: 'pinned__author' })
  const count = h('span', { class: 'pinned__count mono' })
  const show = h(
    'button',
    { type: 'button', class: 'pinned__show' },
    h('span', { class: 'pinned__icon', 'aria-hidden': 'true' }, icon('pin')),
    label,
    text,
    author
  )
  const unpin = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--quiet pinned__unpin',
      'aria-label': t('Unpin'),
      title: t('Unpin')
    },
    icon('x')
  )
  bar.classList.add('pinned')
  bar.setAttribute('aria-label', t('Pinned messages'))
  bar.replaceChildren(show, count, unpin)
  ui = { bar, show, text, author, count, unpin }

  show.addEventListener(
    'click',
    safely(() => {
      const pin = shown()
      if (!pin) return
      jumpTo(pin.id)
      // The next click shows the next pin, wrapping around
      room.pinIndex = (index() + 1) % pinsOf().length
      paint()
    })
  )
  unpin.addEventListener(
    'click',
    safely(() => {
      const pin = shown()
      if (pin) bus.send('pin', { roomId: room.id, messageId: pin.id, pinned: false })
    })
  )
}

export function renderPins(next) {
  try {
    room = next
    paint()
  } catch (err) {
    report(err)
  }
}

// The pin on screen, a number whatever the room holds
function index() {
  return numberOf(room?.pinIndex, 0)
}

// The pins that are records with an id (the room keeps them as a list)
function pinsOf() {
  return listOf(room?.pins).filter((pin) => pin && typeof pin === 'object')
}

function shown() {
  const pins = pinsOf()
  if (pins.length === 0) return null
  if (index() >= pins.length || index() < 0) room.pinIndex = 0
  return pins[index()]
}

function paint() {
  if (!ui) return
  const pin = shown()
  ui.bar.hidden = !pin
  if (!pin) return
  // code as what it says, a chip without its backticks (a block, its first line); the
  // label says it as plain text
  // a poll pinned says it is one, by its question (its text is an older app's line)
  const poll = room.history.find((message) => message.id === pin.id)?.poll
  const raw =
    typeof poll?.question === 'string'
      ? t('Poll · {question}', { question: poll.question })
      : textOf(pin.text, 4096)
  const text = textOf(plainText(raw), 500)
  const total = pinsOf().length
  if (raw.includes('`')) ui.text.replaceChildren(...lineNodes(raw))
  else ui.text.textContent = text
  ui.author.textContent = nameOf(room, pin.from)
  const many = total > 1
  ui.count.hidden = !many
  ui.count.textContent = many ? t('{index} of {count}', { index: index() + 1, count: total }) : ''
  ui.show.setAttribute(
    'aria-label',
    many
      ? t('Pinned message {index} of {count}: {text}. Show it', {
          index: index() + 1,
          count: total,
          text
        })
      : t('Pinned message: {text}. Show it', { text })
  )
}
