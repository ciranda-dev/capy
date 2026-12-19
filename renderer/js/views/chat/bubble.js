// A message's bubble and the group it sits in, as the room's list and a thread draw them
import { icon } from '../../ui/icons.js'
import { veil } from '../../ui/veil.js'
import { t } from '../../i18n.js'
import { h, personAvatar } from './dom.js'
import { attempt, report } from '../../safe.js'
import { timeOf, dayLabel } from './format.js'
import { authorOf, nameOf } from './state.js'
import { clipPlayer } from './clips.js'
import { voicePlayer } from './voice.js'
import { filesView } from './filesview.js'
import { removedNote } from './filesremoved.js'
import { quoteBlock } from './replies.js'
import { messageText } from './mentions.js'
import { linkCard } from './linkpreview.js'
import { inviteCard } from './invitecard.js'
import { stickerArt } from './stickers.js'
import { pollCard, isPoll } from './roompoll.js'
import { translationBlock } from './translate.js'
import { room, jumpTo } from './messages.js'

export function isPinned(id) {
  return room.pins.some((pin) => pin.id === id)
}

export function groupFor(message) {
  const author = authorOf(room, message)
  const stack = h('div', { class: 'group__stack' })
  const meta = h('span', { class: 'group__meta' })
  if (message.mine) {
    const element = h(
      'li',
      { class: 'group group--mine' },
      h('div', { class: 'group__stack-wrap' }, stack, meta)
    )
    return { element, stack, meta }
  }
  const name = h(
    'span',
    { class: 'group__name', dataset: { look: String(author.look) } },
    author.name || t('Unnamed'),
    author.tag ? h('span', { class: 'group__tag mono' }, '#' + author.tag) : null
  )
  if (author.legacy) name.classList.add('mono')
  stack.append(name)
  const element = h(
    'li',
    { class: 'group' },
    personAvatar({
      key: author.key,
      name: author.name || author.tag,
      look: author.look,
      size: 32,
      zoom: true
    }),
    stack
  )
  return { element, stack, meta }
}

// Beside a thread a reply doesn't quote the first message, which is on top of the panel
export function bubble(message, options) {
  try {
    return drawBubble(message, options)
  } catch (err) {
    report(err)
    return brokenBubble(message)
  }
}

export function brokenBubble(message) {
  return h(
    'div',
    {
      class: 'bubble bubble--gone',
      dataset: { id: typeof message?.id === 'string' ? message.id : '' },
      tabindex: '0'
    },
    h('span', { class: 'bubble__gone' }, icon('alert'), t('This message couldn’t be shown'))
  )
}

function drawBubble(message, { inThread = false } = {}) {
  const element = h('div', {
    class: message.mine ? 'bubble bubble--mine' : 'bubble',
    dataset: { id: message.id },
    tabindex: '0',
    'aria-keyshortcuts': 'p r t e'
  })
  if (message.reply && !(inThread && message.reply === message.thread)) {
    element.append(quoteBlock(room, message, jumpTo))
  }
  if (message.mentionsMe) element.classList.add('bubble--mention')
  const art = message.sticker ? stickerArt(message.sticker) : null
  // A sticker this app doesn't have shows its word
  if (message.deleted || message.locked || message.refused) {
    goneBubble(element, message)
  } else if (art) {
    element.classList.add('bubble--sticker')
    element.setAttribute('aria-label', 'Sticker: ' + message.text)
    element.append(
      h(
        'span',
        { class: 'bubble__sticker', role: 'img', 'aria-label': message.text },
        art,
        veil('sticker')
      )
    )
  } else if ((message.voice || message.clip) && message.removedHere) {
    // freed up on this device: no player, which would fetch it, until Download again
    element.classList.add(message.voice ? 'bubble--voice' : 'bubble--clip')
    element.append(removedNote(room.id, message))
  } else if (message.voice) {
    element.classList.add('bubble--voice')
    element.append(voicePlayer(room.id, message, nameOf(room, message.from)))
  } else if (message.clip) {
    element.classList.add('bubble--clip')
    element.append(clipPlayer(room.id, message, nameOf(room, message.from)))
  } else if (isPoll(message)) {
    element.classList.add('bubble--poll')
    element.append(pollCard(room, message))
  } else if (message.files) {
    element.classList.add('bubble--files')
    element.append(filesView(room.id, message, nameOf(room, message.from)))
    if (message.text) element.append(textOfBubble(message))
  } else {
    element.append(textOfBubble(message))
    markCode(element)
  }
  if (message.preview && !message.deleted && !message.locked && !art) {
    // a card that can't be drawn leaves the message without it, never the message gone
    try {
      const card = linkCard(message.preview, { open: !room.secure })
      element.classList.add('bubble--link')
      element.append(card)
    } catch (err) {
      report(err)
    }
  }
  const invite = message.invite && !message.deleted && !message.locked && !art
  const card = invite && attempt(() => inviteCard(message.invite), null)
  if (card) {
    element.classList.add('bubble--link')
    element.append(card)
  }
  const translated = attempt(() => translationBlock(room, message), null)
  if (translated) {
    element.classList.add('bubble--translated')
    element.append(translated)
  }
  // What people write reads in its own direction, whatever the app's
  if (
    message.text &&
    !message.deleted &&
    !message.locked &&
    !art &&
    !message.voice &&
    !message.clip &&
    !isPoll(message) // its question and options take their own direction
  ) {
    element.setAttribute('dir', 'auto')
  }
  if (isPinned(message.id)) {
    element.classList.add('bubble--pinned')
    element.append(
      h(
        'span',
        { class: 'bubble__pin', role: 'img', 'aria-label': t('Pinned'), title: t('Pinned') },
        icon('pin')
      )
    )
  }
  // Theirs say Edited after the time, yours under the group (metaOf, editedInline)
  const edited = isEdited(message)
  if (edited && message.mine) element.append(editedNote())
  if (!message.mine) {
    const time = h('span', { class: 'bubble__time' }, timeOf(message.at))
    if (edited) {
      time.append(
        h(
          'span',
          { class: 'bubble__edited', title: editedTitle(message) },
          h('span', { 'aria-hidden': 'true' }, ' · ' + t('Edited')),
          editedNote()
        )
      )
    }
    if (message.verified === false && !message.legacy && !message.deleted) {
      time.prepend(
        h(
          'span',
          {
            class: 'bubble__unverified',
            title: t("This message's signature doesn't check out"),
            role: 'img',
            'aria-label': t('Unverified')
          },
          icon('alert')
        )
      )
    }
    element.append(time)
  }
  return element
}

function isEdited(message) {
  return !!message.edited && !message.deleted && !message.locked && !message.refused
}

// "Edited Today, 14:05": the last edit's time
function editedTitle(message) {
  const at = message.edited?.at
  return Number.isFinite(at)
    ? t('Edited {day}, {time}', { day: dayLabel(at), time: timeOf(at) })
    : t('Edited')
}

// What a screen reader hears at the end of an edited message
function editedNote() {
  return h('span', { class: 'visually-hidden' }, t(', edited'))
}

// Under your group, after its last message's time: "14:02 · Edited"
export function editedMeta(message) {
  if (!isEdited(message)) return []
  return [
    h(
      'span',
      { class: 'group__edited', title: editedTitle(message), 'aria-hidden': 'true' },
      '· ' + t('Edited')
    )
  ]
}

// Your edited message with more of yours under it in the same group says it in its bubble
export function editedInline(element, message) {
  if (!element || !isEdited(message) || element.querySelector('.bubble__edited')) return
  element.append(
    h(
      'span',
      {
        class: 'bubble__edited bubble__edited--mine',
        title: editedTitle(message),
        'aria-hidden': 'true'
      },
      t('Edited')
    )
  )
}

// Links open and code blocks copy, but never a secure room's
function textOfBubble(message) {
  return messageText(message, undefined, { links: !room.secure, copy: !room.secure })
}

// A bubble that holds a code block takes its column's width
function markCode(element) {
  if (element.querySelector('.code-block')) element.classList.add('bubble--code')
}

function goneBubble(element, message) {
  element.classList.add('bubble--gone')
  if (message.deleted) {
    element.append(h('span', { class: 'bubble__gone' }, icon('trash'), t('Message deleted')))
    return
  }
  // A sealed message longer than a message can be, which no honest Capy sends
  if (message.refused) {
    element.append(
      h(
        'span',
        { class: 'bubble__gone' },
        icon('info'),
        t('This message is longer than a message can be, so Capy didn’t take it in')
      )
    )
    return
  }
  element.title = t('Its key hasn’t reached this device yet')
  element.append(h('span', { class: 'bubble__gone' }, icon('lock'), t('Waiting for this message…')))
}
