// The rows of the open room's list: days, room events, message groups, call cards and typing
import * as settings from '../../settings.js'
import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { getMe } from '../../me.js'
import { h, personAvatar } from './dom.js'
import { report } from '../../safe.js'
import { timeOf, dayLabel, sameDay, sinceOf } from './format.js'
import {
  authorOf,
  nameOf,
  startsGroup,
  isBlocked,
  presentMembers,
  inMainChat,
  threadsOf,
  threadUnread
} from './state.js'
import { pendingRows } from './files.js'
import { meetingCard } from '../schedule/card.js'
import { reactionRow } from './reactions.js'
import { eraseRule } from './secure.js'
import { proposalCard } from '../schedule/proposal.js'
import { groupFor, bubble, brokenBubble, editedMeta, editedInline } from './bubble.js'
import { callCards } from './callcards.js'

export function rows(room) {
  const items = []
  // Nothing from someone you blocked, nor the replies in a thread (they have their own panel)
  const shown = room.history
    .slice(room.first)
    .filter((message) => !isBlocked(room, message) && inMainChat(message))
  const myNewest = [...room.history]
    .reverse()
    .find((message) => message.mine && inMainChat(message))
  const threads = threadsOf(room)
  let previous = null
  for (let i = room.first - 1; i >= 0 && !previous; i--) {
    if (inMainChat(room.history[i])) previous = room.history[i]
  }
  let group = null
  // Rooms keep their whole history for people who join later; a line marks where you came in
  const joined =
    room.joined && room.history.length > 0 && room.history[0].at < room.joined ? room.joined : null
  let joinedShown = false

  if (room.first === 0 && room.reachedStart) {
    items.push(
      h('li', { class: 'room-start' }, t('This is the start of {room}.', { room: room.name }))
    )
  }

  // Calls that ended, oldest first, each placed where it ended among the messages on screen
  const calls = room.calls
    .filter((call) => call.endedAt)
    .sort((a, b) => a.endedAt - b.endedAt)
    .filter((call) => room.first === 0 || !shown[0] || call.endedAt >= shown[0].at)
  let nextCall = 0

  for (const message of shown) {
    while (nextCall < calls.length && calls[nextCall].endedAt <= message.at) {
      items.push(...callCards(room, calls[nextCall++]))
      group = null
    }
    // A message in a shape this app can't draw is a line saying so, never the end of the list
    try {
      if (!previous || !sameDay(previous.at, message.at)) {
        items.push(h('li', { class: 'day' }, h('span', {}, dayLabel(message.at))))
        group = null
      }
      if (joined && !joinedShown && message.at >= joined) {
        joinedShown = true
        items.push(
          h(
            'li',
            { class: 'joined-divider', role: 'separator' },
            h(
              'span',
              {},
              t('You joined · {day}, {time}', { day: dayLabel(joined), time: timeOf(joined) })
            )
          )
        )
        group = null
      }
      if (message.id === room.newFrom) {
        items.push(
          h('li', { class: 'new-divider', role: 'separator' }, h('span', {}, t('NEW MESSAGES')))
        )
        group = null
      }
      const line = lineOf(room, message)
      if (line) {
        items.push(line)
        group = null
        previous = message
        continue
      }
      if (!group || startsGroup(previous, message)) {
        group = groupFor(message)
        items.push(group.element)
      } else if (group.last?.mine) {
        // Edited shows in the bubble here; the group's last message says it under the group
        editedInline(group.lastBubble, group.last)
      }
      const drawn = bubble(message)
      group.stack.append(drawn)
      group.lastBubble = drawn
      const reactions =
        message.deleted || message.locked || message.refused ? null : reactionRow(room, message)
      if (reactions) group.stack.append(reactions)
      const thread = threads.get(message.id)
      if (thread) group.stack.append(threadLine(room, message, thread))
      group.last = message
      previous = message
      if (message.mine) group.meta.replaceChildren(...metaOf(room, message, message === myNewest))
    } catch (err) {
      report(err)
      items.push(
        h('li', { class: 'group' }, h('div', { class: 'group__stack' }, brokenBubble(message)))
      )
      group = null // the next message starts its own group, and reads the last good one
    }
  }

  while (nextCall < calls.length) items.push(...callCards(room, calls[nextCall++]))

  const sending = pendingRows(room)
  items.push(...sending)

  const typing = typingRow(room)
  if (typing) items.push(typing)

  if (shown.length === 0 && sending.length === 0) {
    items.push(
      h(
        'li',
        { class: 'empty-room' },
        h('span', { class: 'empty-room__mark', 'aria-hidden': 'true' }),
        room.broken
          ? [
              h('strong', {}, t('This room couldn’t open on this device')),
              h(
                'span',
                {},
                t(
                  'Capy tries again the next time it starts. Your other devices keep what they had of it.'
                )
              )
            ]
          : room.refused
            ? [
                h('strong', {}, t('This room didn’t let this device in')),
                h(
                  'span',
                  {},
                  t(
                    'Its owner or an admin keeps you out. Your other devices keep what they had of it.'
                  )
                )
              ]
            : room.syncing
              ? [
                  h('strong', {}, t('Bringing this room over')),
                  h(
                    'span',
                    {},
                    t(
                      'It comes from your other devices, with its whole history, as soon as someone in it is online.'
                    )
                  )
                ]
              : [
                  h('strong', {}, t('No messages yet')),
                  h(
                    'span',
                    {},
                    room.secure
                      ? t(
                          'Send the invite to the one you’re meeting. It works for an hour, and only while there’s a place.'
                        )
                      : t('Share the agenda, or copy the invite and bring people in.')
                  ),
                  room.secure ? h('span', { class: 'empty-room__rule' }, eraseRule()) : ''
                ]
      )
    )
  }
  return items
}

// Room events are a line, and a meeting or times proposed for one a card, not a bubble
function lineOf(room, message) {
  const who = () => ({
    name: authorOf(room, message).name || t('Someone'),
    time: timeOf(message.at)
  })
  if (message.left) {
    return eventLine(message, 'joined-divider left-divider', t('{name} left · {time}', who()))
  }
  if (message.renamed !== undefined) {
    return eventLine(
      message,
      'joined-divider renamed-divider',
      t('{name} renamed the room to {room} · {time}', { ...who(), room: message.renamed })
    )
  }
  if (message.pictured !== undefined) {
    const words =
      message.pictured === 'removed'
        ? t('{name} removed the room’s picture · {time}', who())
        : t('{name} changed the room’s picture · {time}', who())
    return eventLine(message, 'joined-divider pictured-divider', words)
  }
  if (message.asking !== undefined) {
    const words =
      message.asking === 'on'
        ? t('{name} turned on Ask to join for calls · {time}', who())
        : t('{name} turned off Ask to join for calls · {time}', who())
    return eventLine(
      message,
      'joined-divider asking-divider',
      words,
      t('Until it’s off, an owner or admin lets each person into the room’s calls.')
    )
  }
  if (message.recordingRule !== undefined) {
    const words =
      message.recordingRule === 'owner'
        ? t('{name} let only the owner record calls · {time}', who())
        : message.recordingRule === 'admins'
          ? t('{name} let only the owner and admins record calls · {time}', who())
          : t('{name} let everyone record calls · {time}', who())
    return eventLine(
      message,
      'joined-divider',
      words,
      t('Everyone in a call sees when someone records it.')
    )
  }
  if (message.meeting) return meetingCard(room.id, message)
  if (message.proposal && !message.deleted && !message.locked) {
    return proposalCard(room.id, message)
  }
  return null
}

function eventLine(message, className, words, title) {
  return h(
    'li',
    { class: className, role: 'separator', title, dataset: { id: message.id } },
    h('span', {}, words)
  )
}

export function typingRow(room) {
  if (!room.typing.length) return null
  const names = room.typing.map((key) => nameOf(room, key))
  const text =
    names.length === 1
      ? t('{name} is typing…', { name: names[0] })
      : names.length === 2
        ? t('{name} and {other} are typing…', { name: names[0], other: names[1] })
        : t('{count} people are typing…', { count: names.length })
  return h(
    'li',
    { class: 'typing', 'aria-live': 'off' },
    h('span', { class: 'typing__dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
    text
  )
}
// A fixed height, so a reply that comes changes its words only
function threadLine(room, root, thread) {
  const count = thread.replies.length
  const unread = threadUnread(room, thread, root.id)
  const faces = h('span', { class: 'thread-line__faces', 'aria-hidden': 'true' })
  for (const key of thread.people.slice(0, 3)) {
    const author = authorOf(room, { from: key, mine: key === getMe()?.key })
    faces.append(
      personAvatar({
        key: author.key,
        name: author.name || author.tag,
        look: author.look,
        size: 22
      })
    )
  }
  const when = h(
    'span',
    { class: 'thread-line__when', dataset: { at: String(thread.last.at) } },
    sinceOf(thread.last.at)
  )
  const line = h(
    'button',
    {
      type: 'button',
      class: unread > 0 ? 'thread-line thread-line--unread' : 'thread-line',
      dataset: { thread: root.id },
      'aria-label': threadLabel(count, thread.last.at, unread)
    },
    faces,
    h(
      'span',
      { class: 'thread-line__count' },
      count === 1 ? t('1 reply') : t('{count} replies', { count })
    ),
    h('span', { class: 'thread-line__dot', 'aria-hidden': 'true' }, '·'),
    when,
    unread > 0
      ? h('span', { class: 'thread-line__new' }, t('{count} new', { count: unread }))
      : null,
    h('span', { class: 'thread-line__go', 'aria-hidden': 'true' }, icon('chevronRight'))
  )
  line.addEventListener('click', (event) => {
    event.stopPropagation()
    events.emit('open-thread', { roomId: room.id, id: root.id })
  })
  return line
}

function threadLabel(count, at, unread) {
  const base = t('Open the thread: {replies}, last reply {when}', {
    replies: count === 1 ? t('1 reply') : t('{count} replies', { count }),
    when: sinceOf(at)
  })
  return unread > 0 ? base + ', ' + t('{count} new', { count: unread }) : base
}

// Under your messages: the time, and for your newest one whether others have it and read it
function metaOf(room, message, newest) {
  const parts = [timeOf(message.at), ...editedMeta(message)]
  // A deleted message has nothing left to deliver or read: its time only
  if (!newest || message.deleted) return parts
  const readers =
    settings.get('readReceipts') === false
      ? []
      : Object.entries(room.receipts || {}).filter(
          ([key, until]) => until >= message.id && room.members.get(key)?.me !== true
        )
  // Someone removed or blocked gets nothing from you, so they don't hold "everyone" back
  const others = presentMembers(room).filter(
    (member) => !member.me && !member.banned && !member.blocked
  )
  // Seen only once everyone has read it: never who has, even in a group
  const read = new Set(readers.map(([key]) => key))
  if (readers.length > 0 && others.length > 0 && others.every((member) => read.has(member.key))) {
    parts.push(
      h(
        'span',
        { class: 'group__status group__status--seen', title: t('Seen') },
        icon('checks'),
        t('Seen')
      )
    )
    return parts
  }
  const holders = others.filter((member) => (room.delivered?.[member.key] || '') >= message.id)
  if (holders.length === 0) {
    parts.push(h('span', { class: 'group__status', title: t('Sent') }, icon('check'), t('Sent')))
    return parts
  }
  // Only that it's there, and how many have it in a group: not who, and never when
  const label =
    others.length > 1 && holders.length < others.length
      ? t('Delivered to {count} of {total}', { count: holders.length, total: others.length })
      : t('Delivered')
  parts.push(
    h(
      'span',
      { class: 'group__status group__status--delivered', title: label },
      icon('checks'),
      label
    )
  )
  return parts
}
