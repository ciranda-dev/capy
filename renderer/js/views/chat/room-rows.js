// The rooms' rows in the sidebar's list and in its rail, each with its menu.
import { t } from '../../i18n.js'
import * as router from '../../router.js'
import { icon } from '../../ui/icons.js'
import { h, personAvatar, mutedIcon } from './dom.js'
import { report, listOf, attempt } from '../../safe.js'
import { showMenu } from './popups.js'
import { pendingJoinRow, openJoin, cancelJoin, stillWaiting } from './newroom.js'
import { confirmLeave } from './leave.js'
import { mayRename, openRename } from './rename.js'
import { mayAskToJoin, openAskToJoin } from './ask-to-join.js'
import { mayShowRecordRule, openRecordRule } from './record-rule.js'
import { asksIn, myAsk } from '../call/asks.js'
import { mayPicture, pictureItems } from './room-photo.js'
import { shortWhen } from './format.js'
import { textOf } from './filewords.js'
import { lineNodes } from './codeblock.js'
import { capyAsText } from '../../data/capy.js'
import { eraseClock } from './secure.js'
import { ui } from './sidebar.js'
import {
  chat,
  roomLook,
  unreadCount,
  unreadMentions,
  lastMessage,
  isMuted,
  setMuted,
  isPinnedRoom,
  setPinnedRoom,
  nameOf,
  roomPresence,
  isLine,
  runsRoom
} from './state.js'

// The rows are drawn again, maybe in another order: the focus stays on its room. api: { openRoom,
// copyInvite }
export function drawRooms({ list, railRooms }, rooms, all, api) {
  keepFocus(list, () => list.replaceChildren(...rowsOf(rooms, roomRow, pendingRow(), api)))
  keepFocus(railRooms, () =>
    railRooms.replaceChildren(...rowsOf(all, railRow, railPendingJoin(), api))
  )
}

function previewOf(room) {
  // your ask to join the room's call waits for an owner or an admin
  if (myAsk(room.id)?.asking && !room.call.some((person) => person.me)) {
    return t('Waiting to be let in')
  }
  if (room.call.length > 0) {
    // your other device in the call is you too
    const names = room.call.map((person) =>
      person.me || person.mine ? t('you') : nameOf(room, person.key)
    )
    return t('In the call: {names}', { names: names.join(', ') })
  }
  if (room.typing.length > 0) {
    const names = room.typing.map((key) => nameOf(room, key))
    return names.length === 1
      ? t('{name} is typing…', { name: names[0] })
      : t('{count} people are typing…', { count: names.length })
  }
  const message = lastMessage(room)
  if (!message) {
    if (room.broken) return t('Couldn’t open on this device')
    if (room.refused) return t('Didn’t let this device in')
    return room.syncing ? t('Coming over from your other devices…') : t('No messages yet')
  }
  const text = previewText(message) // a caption, or what the files are
  if (message.mine) return withText(t('you: {text}', { text: HOLE }), text)
  const member = room.members.get(message.from)
  return member?.name ? [member.name + ': ', ...text] : text
}

const HOLE = '\u0000' // where a translated line takes the message's own nodes

// The last message as the row says it: its text, and its code as a chip without its backticks, a
// block as its first line
function previewText(message) {
  const plain =
    typeof message.text === 'string' &&
    message.text.includes('`') &&
    !message.deleted &&
    !message.locked &&
    !message.sticker &&
    !message.voice &&
    !message.clip &&
    !message.files?.length &&
    !isLine(message)
  return plain ? lineNodes(message.text, capyAsText) : [textOf(message)]
}

// A translated line with the message's nodes in its hole
function withText(line, nodes) {
  const [before, after = ''] = line.split(HOLE)
  return [before, ...nodes, after].filter((node) => node !== '')
}

function roomRow(room, api) {
  const count = unreadCount(room)
  const muted = isMuted(room)
  const active = chat.current === room && router.currentPane() !== 'upcoming'
  const message = lastMessage(room)
  // a dot only in a room of two; a group says who is online in the tooltip
  const presence = attempt(() => roomPresence(room), { dot: false, status: null, online: 0 })
  const group = presence.others > 1

  const side = h('span', { class: 'room-row__side' })
  if (room.call.length > 0) side.append(callMark(room))
  else if (message) side.append(timeMark(message.at))
  // Under it, in a line: the pin, then the unread count or the muted mark
  const marks = isPinnedRoom(room) ? [pinMark()] : []
  if (count > 0) {
    // Someone mentioned you: an @ by the count, lit even in a muted room
    if (unreadMentions(room) > 0) {
      marks.push(h('span', { class: 'badge badge--mention', title: t('Mentioned you') }, '@'))
    }
    marks.push(
      h(
        'span',
        {
          class: muted ? 'badge badge--muted' : 'badge',
          'aria-label': t('{count} unread', { count })
        },
        count > 99 ? '99+' : String(count)
      )
    )
  } else if (muted) {
    marks.push(mutedIcon())
  }
  if (marks.length > 1) side.append(h('span', { class: 'room-row__badges' }, ...marks))
  else side.append(...marks)

  const row = h(
    'button',
    {
      type: 'button',
      class:
        'room-row' +
        (active ? ' room-row--active' : '') +
        (count > 0 && !muted ? ' room-row--unread' : '') +
        (room.typing.length ? ' room-row--typing' : '') +
        (room.call.length ? ' room-row--call' : ''),
      'aria-current': active ? 'page' : null,
      title: rowTitle(room, group, presence),
      dataset: { room: room.id }
    },
    personAvatar({
      photo: room.photo,
      name: room.name,
      look: roomLook(room),
      size: 42,
      online: presence.dot,
      status: presence.status
    }),
    h(
      'span',
      { class: 'room-row__text' },
      h(
        'span',
        { class: 'room-row__name' },
        room.secure
          ? h('span', { class: 'room-row__shield', title: t('Secure room') }, icon('shield'))
          : '',
        room.name
      ),
      h('span', { class: 'room-row__preview' }, room.secure ? eraseMark(room) : '', previewOf(room))
    ),
    side
  )
  row.addEventListener('click', () => api.openRoom(room))
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    roomMenu(room, row, api, event)
  })
  onMenuKey(row, () => roomMenu(room, row, api))
  return h('li', {}, row)
}

// The row's tooltip: who of a group is online, and for its owner and admins, how many wait to
// join its call
function rowTitle(room, group, presence) {
  const online =
    group && presence.online > 0
      ? t('{online} of {count} online', { online: presence.online, count: presence.others })
      : ''
  const waiting = runsRoom(room) ? asksIn(room.id).length : 0
  const asks = waiting > 0 ? t('· {count} waiting to join', { count: waiting }) : ''
  const title = [online, asks].filter(Boolean).join(' ')
  return title || null
}

// When the room's last message came, as the list says it; the sidebar's renderTimes writes it
// again as time passes
function timeMark(at) {
  const date = new Date(at)
  const datetime = Number.isNaN(date.getTime()) ? null : date.toISOString()
  return h('time', { class: 'room-row__time', datetime }, shortWhen(at))
}

// A secure room's line starts with when it is erased (its clock, or "when the call ends")
function eraseMark(room) {
  const clock = eraseClock(room.secure, listOf(room.call).length > 0)
  if (!clock.text) return ''
  return h(
    'span',
    { class: 'room-row__erase' + (clock.soon ? ' is-soon' : ''), dataset: { erase: room.id } },
    h('time', { datetime: clock.at ? new Date(clock.at).toISOString() : null }, clock.text),
    ' · '
  )
}

// Pinned to the top of the list on this device
function pinMark() {
  return h(
    'span',
    { class: 'room-row__pin', role: 'img', 'aria-label': t('Pinned'), title: t('Pinned') },
    icon('pin')
  )
}

// A call in the room: a green phone and how many are in it
function callMark(room) {
  const count = room.call.length
  return h(
    'span',
    { class: 'room-row__call', 'aria-label': t('{count} in the call', { count }) },
    icon('phone'),
    String(count)
  )
}

function roomMenu(room, anchor, api, event) {
  const muted = isMuted(room)
  const pinned = isPinnedRoom(room)
  const rail = anchor.classList.contains('rail-room')
  showMenu(
    anchor,
    [
      {
        label: pinned ? t('Unpin') : t('Pin to top'),
        run: () => {
          setPinnedRoom(room, !pinned)
          focusRoom(room, rail)
        }
      },
      {
        label: muted ? t('Unmute notifications') : t('Mute notifications'),
        run: () => setMuted(room, !muted)
      },
      // A secure room's invite is only its owner's to share
      ...(room.invite ? [{ label: t('Copy invite'), run: () => api.copyInvite(room) }] : []),
      // its owner and its admins (a secure room's owner alone)
      ...(mayRename(room) ? [{ label: t('Rename room'), run: () => openRename(room) }] : []),
      // its picture, by the same people
      ...(mayPicture(room) ? pictureItems(room) : []),
      // Ask to join for its calls, by the same people (never in a secure room)
      ...(mayAskToJoin(room)
        ? [{ label: t('Ask to join calls…'), run: () => openAskToJoin(room, anchor) }]
        : []),
      ...(mayShowRecordRule(room)
        ? [{ label: t('Who can record calls…'), run: () => openRecordRule(room) }]
        : []),
      // any room but a secure one, which ends with its call
      ...(room.secure
        ? []
        : [{ label: t('Leave room'), danger: true, run: () => confirmLeave(room) }])
    ],
    event ? { x: event.clientX, y: event.clientY } : {}
  )
}

// The row's menu from the keyboard: the menu key or Shift+F10 on its row (macOS has no
// keyboard context menu of its own)
function onMenuKey(element, open) {
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
    event.preventDefault()
    open()
  })
}

// The menu of a join that waits, on its row and its place in the rail, from a right-click or the
// keyboard: it calls the join off
function joinMenu(element) {
  const open = (event) =>
    showMenu(
      element,
      [{ label: t('Cancel joining'), danger: true, run: () => cancelJoin() }],
      event ? { x: event.clientX, y: event.clientY } : {}
    )
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    open(event)
  })
  onMenuKey(element, () => open())
  return element
}

// A pin moves the room and the rows are drawn again: the focus goes to its new row
function focusRoom(room, rail) {
  const list = rail ? ui.railRooms : ui.list
  list.querySelector(`[data-room="${window.CSS.escape(room.id)}"]`)?.focus()
}

function railRow(room, api) {
  const count = unreadCount(room)
  const muted = isMuted(room)
  const pinned = isPinnedRoom(room)
  const active = chat.current === room && router.currentPane() !== 'upcoming'
  const name = pinned ? t('{room}, pinned', { room: room.name }) : room.name
  const button = h(
    'button',
    {
      type: 'button',
      class: 'rail-room' + (active ? ' rail-room--active' : ''),
      'aria-label': count ? t('{room}, {count} unread', { room: name, count }) : name,
      title: room.name,
      'aria-current': active ? 'page' : null,
      dataset: { room: room.id }
    },
    personAvatar({ photo: room.photo, name: room.name, look: roomLook(room), size: 46 })
  )
  if (pinned) {
    button.append(h('span', { class: 'rail-room__pin', 'aria-hidden': 'true' }, icon('pin')))
  }
  if (room.call.length > 0) {
    button.classList.add('rail-room--call')
    button.append(h('span', { class: 'rail-room__call', 'aria-hidden': 'true' }, icon('phone')))
  }
  if (count > 0) {
    button.append(
      h(
        'span',
        { class: muted ? 'badge badge--muted rail-room__badge' : 'badge rail-room__badge' },
        count > 99 ? '99+' : String(count)
      )
    )
  }
  button.addEventListener('click', () => api.openRoom(room))
  button.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    roomMenu(room, button, api, event)
  })
  onMenuKey(button, () => roomMenu(room, button, api))
  return h('li', {}, button)
}

// The rail's version of the pending join: a spinner where the room will be, a clock once it has
// waited long
function railPendingJoin() {
  if (!chat.joining) return null
  const still = stillWaiting()
  const label = still ? t('Still waiting for a member to let you in') : t('Joining a room…')
  const button = h(
    'button',
    {
      type: 'button',
      class: 'rail-room rail-room--pending',
      'aria-label': label,
      title: label,
      dataset: { pending: 'join' }
    },
    h(
      'span',
      { class: 'room-row__pending-mark' },
      still ? icon('clock') : h('span', { class: 'spinner' })
    )
  )
  button.addEventListener('click', () => openJoin())
  joinMenu(button)
  return h('li', {}, button)
}

// The list's pending row, with its menu
function pendingRow() {
  const row = pendingJoinRow()
  if (row) joinMenu(row.querySelector('button'))
  return row
}

// The rows of a list: the pinned rooms, then a join on its way (where its room will land), then
// the others
function rowsOf(rooms, row, pending, api) {
  let cut = rooms.findIndex((room) => !isPinnedRoom(room))
  if (cut === -1) cut = rooms.length
  const draw = (room) => safeRow(room, row, api)
  return [...rooms.slice(0, cut).map(draw), pending || '', ...rooms.slice(cut).map(draw)]
}

// A room whose row can't be drawn (something in it of a shape this app doesn't expect) is still
// in the list, by its name, and opens: the other rooms' rows never go with it
function safeRow(room, row, api) {
  try {
    return row(room, api)
  } catch (err) {
    report(err)
    const name = typeof room?.name === 'string' && room.name ? room.name : t('Room')
    const button = h(
      'button',
      { type: 'button', class: 'room-row', dataset: { room: String(room?.id ?? '') } },
      h('span', { class: 'room-row__text' }, h('span', { class: 'room-row__name' }, name))
    )
    button.addEventListener('click', () => api.openRoom(room))
    return h('li', {}, button)
  }
}

// The keyboard focus in a list, kept across a redraw: on the same room's row (or the pending
// join's) wherever it moved, else (that room is gone) on the row now where it was
function keepFocus(list, draw) {
  const element = document.activeElement
  const rows = () => [...list.querySelectorAll('button')]
  const index = element && list.contains(element) ? rows().indexOf(element) : -1
  if (index === -1) return draw()
  let selector = null
  if (element.dataset.room) selector = `[data-room="${window.CSS.escape(element.dataset.room)}"]`
  else if (element.dataset.pending) selector = '[data-pending]'
  draw()
  const target =
    (selector && list.querySelector(selector)) || rows()[Math.min(index, rows().length - 1)]
  target?.focus({ preventScroll: true })
}
