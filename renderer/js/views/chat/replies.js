// Replies: Reply on a message (or R on it) puts a "Replying to" bar over the composer,
// and what you send next answers it, text, files or a sticker; Esc or × lets it go. A reply's
// bubble quotes what it answers, one line, as it is in the room now (or as the worker
// quoted it, when it isn't loaded here); clicking the quote jumps to it.
import { icon } from '../../ui/icons.js'
import { h } from './dom.js'
import { nameOf } from './state.js'
// still loaded here, so every module loads in the order it did
import './files.js'
import { lineNodes } from './codeblock.js'
import { capyAsText } from '../../data/capy.js'
import { t } from '../../i18n.js'
import { textOf } from './filewords.js'

let ui = null
let replying = null // { roomId, message } while the composer answers a message
let before = null // what the composer does first (an edit open there closes)

// The bar over the composer's field
export function mountReplyBar(form, field, input) {
  const name = h('strong', { class: 'reply-bar__name' })
  const text = h('span', { class: 'reply-bar__text' })
  const cancel = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--quiet reply-bar__cancel',
      'aria-label': 'Cancel reply',
      title: 'Cancel reply'
    },
    icon('x')
  )
  const element = h(
    'div',
    { class: 'reply-bar', hidden: true, role: 'status' },
    h('span', { class: 'reply-bar__icon', 'aria-hidden': 'true' }, icon('reply')),
    h(
      'span',
      { class: 'reply-bar__body' },
      h('span', { class: 'reply-bar__label' }, 'Replying to ', name),
      text
    ),
    cancel
  )
  form.insertBefore(element, field)
  ui = { element, name, text, input }
  cancel.addEventListener('click', () => {
    clearReply()
    input.focus()
  })
}

// The composer's edit and its reply are never open together: `fn` runs as a reply starts
export function beforeReply(fn) {
  before = fn
}

export function startReply(room, message) {
  before?.()
  replying = { roomId: room.id, message }
  ui.name.textContent = message.mine ? 'yourself' : nameOf(room, message.from)
  ui.text.replaceChildren(...lineOf(message, summaryOf(message)))
  ui.element.hidden = false
  ui.input.focus()
}

// The id of the message the composer answers in this room, or undefined
export function replyTo(room) {
  return replying && room && replying.roomId === room.id ? replying.message.id : undefined
}

export function isReplying() {
  return replying !== null
}

export function clearReply() {
  replying = null
  if (ui) ui.element.hidden = true
}

// What a message says, in one line: its text, or what it is
export function summaryOf(message) {
  if (message.deleted) return t('Message deleted') // the original was deleted
  if (message.locked) return t('Waiting for this message…') // its key hasn't come yet
  if (message.sticker) return 'Sticker · ' + message.text
  if (message.voice) return 'Voice message'
  if (message.clip) return 'Video message'
  return textOf(message)
}

// The quote at the top of a reply's bubble: the message it answers, live from the room
// when it's loaded here
export function quoteBlock(room, message, jumpTo) {
  const original = findMessage(room, message.reply) || message.quote
  if (!original) {
    return h('span', { class: 'quote quote--gone' }, 'Replying to a message that isn’t here')
  }
  const name = original.mine ? 'You' : nameOf(room, original.from)
  const text = summaryOf(original)
  const quote = h(
    'button',
    {
      type: 'button',
      class: 'quote',
      'aria-label': 'Replying to ' + name + ': ' + text + '. Show it'
    },
    h('span', { class: 'quote__name' }, name),
    h('span', { class: 'quote__text' }, lineOf(original, text))
  )
  quote.addEventListener('click', (event) => {
    event.stopPropagation()
    jumpTo(original.id)
  })
  return quote
}

// What a quote or the Replying-to bar says: a text message's code as a chip without its
// backticks, a block as its first line, on the one line; anything else as summaryOf says it
function lineOf(original, summary) {
  const plain =
    typeof original.text === 'string' &&
    original.text.includes('`') &&
    !original.deleted &&
    !original.locked &&
    !original.sticker &&
    !original.voice &&
    !original.clip &&
    !original.files?.length
  return plain ? lineNodes(original.text, capyAsText) : [summary]
}

// A loaded message by id: the history is sorted by id
function findMessage(room, id) {
  const history = room.history
  let lo = 0
  let hi = history.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (history[mid].id === id) return history[mid]
    if (history[mid].id < id) lo = mid + 1
    else hi = mid - 1
  }
  return null
}
