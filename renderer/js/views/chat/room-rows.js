import { t } from '../../i18n.js'
import * as router from '../../router.js'
import { icon } from '../../ui/icons.js'
import { h, iconButton, personAvatar, mutedIcon } from './dom.js'
import { report, listOf, attempt, safely } from '../../safe.js'
import { showMenu } from './popups.js'
import { pendingJoinRow, openJoin, cancelJoin, stillWaiting } from './newroom.js'
import { confirmLeave } from './leave.js'
import { mayRename, openRename } from './rename.js'
import { mayAskToJoin, openAskToJoin } from './ask-to-join.js'
import { mayShowRecordRule, openRecordRule } from './record-rule.js'
import { mayShareWithAi, openAiTools } from './ai-tools.js'
import { asksIn, myAsk } from '../call/asks.js'
import { isHuddle } from '../call/limit.js'
import { mayPicture, pictureItems } from './room-photo.js'
import { shortWhen } from './format.js'
import { textOf } from './filewords.js'
import { lineNodes } from './codeblock.js'
import { capyAsText } from '../../data/capy.js'
import { eraseClock } from './secure.js'
import { ui } from './sidebar.js'
import { sections, groupOf, isCollapsed, setCollapsed, PERSONAL } from '../../groups.js'
import { initialOf } from '../../ui/avatar.js'
import {
  chat,
  roomFace,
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

const ASIDE = ['upcoming', 'people']

export function drawRooms({ list, railRooms }, rooms, all, api, searching = false) {
  const parts = sections(rooms)
  keepFocus(list, () =>
    list.replaceChildren(
      ...(parts ? groupRows(parts, api, searching) : rowsOf(rooms, roomRow, pendingRow(), api))
    )
  )
  const railParts = sections(all)
  keepFocus(railRooms, () =>
    railRooms.replaceChildren(
      ...(railParts ? railGroupRows(railParts, api) : rowsOf(all, railRow, railPendingJoin(), api))
    )
  )
}

function groupRows(parts, api, searching) {
  return parts.flatMap((part) => {
    if (part.id === null) return rowsOf(part.rooms, roomRow, null, api)
    const personal = part.id === PERSONAL
    if (searching && part.rooms.length === 0 && !(personal && chat.joining)) return ''
    const open = searching || !isCollapsed(part.id)
    const name = personal ? t('Personal') : part.group.name
    const shown = open ? part.rooms : part.rooms.filter((room) => chat.current === room)
    const unread = part.rooms.reduce(
      (sum, room) => sum + (isMuted(room) ? 0 : unreadCount(room)),
      0
    )
    const id = 'side-group-' + part.id
    const count = part.rooms.length
    const label = [
      name,
      count === 1 ? t('1 room') : t('{count} rooms', { count }),
      unread > 0 ? t('{count} unread', { count: unread }) : ''
    ]
      .filter(Boolean)
      .join(', ')
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'side-group__toggle',
        'aria-expanded': String(open),
        'aria-controls': id,
        'aria-disabled': searching ? 'true' : null,
        'aria-label': label,
        dataset: { group: part.id }
      },
      h('span', { class: 'side-group__chevron', 'aria-hidden': 'true' }, icon('chevronDown')),
      personal
        ? h(
            'span',
            { class: 'side-group__mark side-group__mark--personal', 'aria-hidden': 'true' },
            icon('user')
          )
        : h('span', { class: 'side-group__mark', 'aria-hidden': 'true' }, initialOf(name)),
      h('span', { class: 'side-group__name' }, name),
      !open && unread > 0
        ? h('span', { class: 'badge side-group__unread' }, unread > 99 ? '99+' : String(unread))
        : h('span', { class: 'side-group__count mono', 'aria-hidden': 'true' }, String(count))
    )
    toggle.addEventListener('click', () => !searching && setCollapsed(part.id, open))
    const more =
      !personal &&
      iconButton('more', t('More for {name}', { name }), {
        class: 'btn btn--sm btn--icon btn--quiet side-group__more',
        'aria-haspopup': 'menu',
        dataset: { group: part.id }
      })
    if (more) {
      more.addEventListener(
        'click',
        safely(() => showMenu(more, part.group.menu(), { align: 'end' }))
      )
    }
    const pending = personal ? pendingRow() : null
    const rows = rowsOf(shown, roomRow, pending, api)
    if (open && count === 0 && !pending) {
      rows.push(
        h(
          'li',
          { class: 'side-group__empty' },
          personal ? t('No personal rooms yet.') : t('No rooms of {name} here yet.', { name })
        )
      )
    }
    return h(
      'li',
      { class: 'side-group' + (personal ? '' : ' side-group--org'), dataset: { group: part.id } },
      h('div', { class: 'side-group__head' }, toggle, more || ''),
      h(
        'ul',
        { class: 'side__rooms side-group__rooms', id, role: 'list', 'aria-label': name },
        rows
      )
    )
  })
}

function railGroupRows(parts, api) {
  return parts.flatMap((part) => {
    const rows = rowsOf(part.rooms, railRow, part.id === PERSONAL ? railPendingJoin() : null, api)
    if (!part.group || part.rooms.length === 0) return rows
    const name = part.group.name
    return [
      h(
        'li',
        { class: 'rail-group', title: name, 'aria-hidden': 'true' },
        h('span', { class: 'rail-group__mark' }, initialOf(name))
      ),
      ...rows
    ]
  })
}
function previewOf(room) {
  if (myAsk(room.id)?.asking && !room.call.some((person) => person.me)) {
    return t('Waiting to be let in')
  }
  if (room.call.length > 0) {
    const names = room.call.map((person) =>
      person.me || person.mine ? t('you') : nameOf(room, person.key)
    )
    return isHuddle(room.call)
      ? t('In the huddle: {names}', { names: names.join(', ') })
      : t('In the call: {names}', { names: names.join(', ') })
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
  const name = nameOf(room, message.from)
  if (message.joined) return [t('{name} joined the room', { name })]
  if (message.left) return [t('{name} left the room', { name })]
  if (message.removed && message.mine) return [t('You were removed from the room')]
  if (message.removed) return [t('{name} was removed from the room', { name })]
  const text = previewText(message)
  if (message.mine) return withText(t('you: {text}', { text: HOLE }), text)
  const member = room.members.get(message.from)
  return member?.name ? [member.name + ': ', ...text] : text
}

const HOLE = '\u0000'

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

function withText(line, nodes) {
  const [before, after = ''] = line.split(HOLE)
  return [before, ...nodes, after].filter((node) => node !== '')
}

function roomRow(room, api) {
  const count = unreadCount(room)
  const muted = isMuted(room)
  const active = chat.current === room && !ASIDE.includes(router.currentPane())
  const face = roomFace(room)
  const message = lastMessage(room)
  const presence = attempt(() => roomPresence(room), { dot: false, status: null, online: 0 })
  const group = presence.others > 1

  const side = h('span', { class: 'room-row__side' })
  if (room.call.length > 0) side.append(callMark(room))
  else if (message) side.append(timeMark(message.at))
  const marks = isPinnedRoom(room) ? [pinMark()] : []
  if (count > 0) {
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
      ...face,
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
        face.name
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

function timeMark(at) {
  const date = new Date(at)
  const datetime = Number.isNaN(date.getTime()) ? null : date.toISOString()
  return h('time', { class: 'room-row__time', datetime }, shortWhen(at))
}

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

function pinMark() {
  return h(
    'span',
    { class: 'room-row__pin', role: 'img', 'aria-label': t('Pinned'), title: t('Pinned') },
    icon('pin')
  )
}

function callMark(room) {
  const count = room.call.length
  const huddle = isHuddle(room.call)
  return h(
    'span',
    {
      class: 'room-row__call',
      'aria-label': huddle
        ? t('{count} in the huddle', { count })
        : t('{count} in the call', { count })
    },
    icon(huddle ? 'headphones' : 'phone'),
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
      ...(room.invite ? [{ label: t('Copy invite'), run: () => api.copyInvite(room) }] : []),
      ...(mayRename(room) ? [{ label: t('Rename room'), run: () => openRename(room) }] : []),
      ...(mayPicture(room) ? pictureItems(room) : []),
      ...(mayAskToJoin(room)
        ? [{ label: t('Ask to join calls…'), run: () => openAskToJoin(room, anchor) }]
        : []),
      ...(mayShowRecordRule(room)
        ? [{ label: t('Who can record calls…'), run: () => openRecordRule(room) }]
        : []),
      // whether AI tools on this computer may read it (never a secure room)
      ...(mayShareWithAi(room) ? [{ label: t('AI tools…'), run: () => openAiTools(room) }] : []),
      ...(room.secure
        ? []
        : [{ label: t('Leave room'), danger: true, run: () => confirmLeave(room) }])
    ],
    event ? { x: event.clientX, y: event.clientY } : {}
  )
}

function onMenuKey(element, open) {
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
    event.preventDefault()
    open()
  })
}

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

function focusRoom(room, rail) {
  const list = rail ? ui.railRooms : ui.list
  list.querySelector(`[data-room="${window.CSS.escape(room.id)}"]`)?.focus()
}

function railRow(room, api) {
  const count = unreadCount(room)
  const muted = isMuted(room)
  const pinned = isPinnedRoom(room)
  const active = chat.current === room && !ASIDE.includes(router.currentPane())
  const face = roomFace(room)
  const group = groupOf(room.id)
  const named = group ? t('{room}, {org}', { room: face.name, org: group.name }) : face.name
  const name = pinned ? t('{room}, pinned', { room: named }) : named
  const button = h(
    'button',
    {
      type: 'button',
      class: 'rail-room' + (active ? ' rail-room--active' : ''),
      'aria-label': count ? t('{room}, {count} unread', { room: name, count }) : name,
      title: named,
      'aria-current': active ? 'page' : null,
      dataset: { room: room.id }
    },
    personAvatar({ ...face, size: 46 })
  )
  if (pinned) {
    button.append(h('span', { class: 'rail-room__pin', 'aria-hidden': 'true' }, icon('pin')))
  }
  if (room.call.length > 0) {
    button.classList.add('rail-room--call')
    const mark = icon(isHuddle(room.call) ? 'headphones' : 'phone')
    button.append(h('span', { class: 'rail-room__call', 'aria-hidden': 'true' }, mark))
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

function pendingRow() {
  const row = pendingJoinRow()
  if (row) joinMenu(row.querySelector('button'))
  return row
}

function rowsOf(rooms, row, pending, api) {
  let cut = rooms.findIndex((room) => !isPinnedRoom(room))
  if (cut === -1) cut = rooms.length
  const draw = (room) => safeRow(room, row, api)
  return [...rooms.slice(0, cut).map(draw), pending || '', ...rooms.slice(cut).map(draw)]
}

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

function keepFocus(list, draw) {
  const element = document.activeElement
  const rows = () => [...list.querySelectorAll('button')]
  const index = element && list.contains(element) ? rows().indexOf(element) : -1
  if (index === -1) return draw()
  let selector = null
  if (element.dataset.room) selector = `[data-room="${window.CSS.escape(element.dataset.room)}"]`
  else if (element.dataset.pending) selector = '[data-pending]'
  else if (element.dataset.group) {
    const kind = element.classList.contains('side-group__more') ? 'more' : 'toggle'
    selector = `.side-group__${kind}[data-group="${window.CSS.escape(element.dataset.group)}"]`
  }
  draw()
  const target =
    (selector && list.querySelector(selector)) || rows()[Math.min(index, rows().length - 1)]
  target?.focus({ preventScroll: true })
}
