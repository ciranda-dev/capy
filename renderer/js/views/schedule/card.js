// A meeting in the room's messages: where someone scheduled, changed or cancelled one, a card with what it is now
// (title, when, how it repeats, the agenda's size), your answer for its next occurrence (or the one the change was
// about), Join while it's on, and Add to calendar. The message only says which meeting; the card reads it from the
// meeting's signed records, so a message another app wrote can't make a card say anything else.
import { icon } from '../../ui/icons.js'
import { h } from '../chat/dom.js'
import { lengthName } from './editor.js'
import { t } from '../../i18n.js'
import { openDetail, rsvp, calendarMenu, saneItems, meetingFor } from './detail.js'
import { soon, checkinButton } from './checkin.js'
import { attempt, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { nameOf, when, zoneNote, repeats, repeatLabel, joinable, join } from './state.js'
import { joinLabel } from '../call/asks.js' // Ask to join

const VERBS = {
  scheduled: (name) => t('{name} scheduled a meeting', { name }),
  changed: (name) => t('{name} changed a meeting', { name }),
  cancelled: (name) => t('{name} cancelled', { name })
}

// roomId, message: { from, at, meeting: { id, action, occurrence } } → an <li>, always: a
// message another app wrote that can't be drawn is a line saying so
export function meetingCard(roomId, message) {
  try {
    return drawCard(roomId, message)
  } catch (err) {
    report(err)
    return brokenItem('li', 'meeting-card')
  }
}

function drawCard(roomId, message) {
  const mine = message?.meeting && typeof message.meeting === 'object' ? message.meeting : {}
  const id = textOf(mine.id, 300)
  const occurrence = textOf(mine.occurrence, 300)
  // an action this app doesn't know is read as a new meeting
  const action = Object.hasOwn(VERBS, mine.action) ? mine.action : 'scheduled'
  const meeting = meetingFor(roomId, id)
  const element = h('li', { class: 'meeting-card meeting-card--' + action })
  const by = h(
    'p',
    { class: 'meeting-card__by' },
    icon(action === 'cancelled' ? 'x' : 'calendar'),
    h('span', {}, VERBS[action](textOf(nameOf(roomId, textOf(message?.from, 300)), 200)))
  )
  if (!meeting) {
    element.append(
      h(
        'div',
        { class: 'meeting-card__box' },
        by,
        h('p', { class: 'meeting-card__gone' }, t('This meeting isn’t here yet.'))
      )
    )
    return element
  }
  const now = Date.now()
  const mineItems = saneItems().filter((one) => one.roomId === roomId && one.meetingId === id)
  const item =
    (occurrence && mineItems.find((one) => one.occurrence === occurrence)) ||
    mineItems.find((one) => !one.cancelled && (one.end > now || one.callId)) ||
    null
  const cancelled = meeting.cancelled || (action === 'cancelled' && !!item?.cancelled)
  const title = item?.title || textOf(meeting.title, 300)
  const lines = []
  if (item) {
    lines.push(h('span', {}, icon('clock'), when(item) + ' · ' + lengthName(item.minutes)))
    const note = zoneNote(item)
    if (note) lines.push(h('span', {}, icon('globe'), note))
  } else {
    lines.push(
      h('span', {}, icon('clock'), cancelled ? t('No more dates') : t('Nothing coming up'))
    )
  }
  if (repeats(meeting)) {
    lines.push(
      h(
        'span',
        {},
        icon('repeat'),
        attempt(() => repeatLabel(meeting), '')
      )
    )
  }
  const agenda = item?.agenda || meeting.agenda
  if (agenda.length) {
    lines.push(
      h(
        'span',
        {},
        icon('agenda'),
        agenda.length === 1 ? t('1 item') : t('{count} items', { count: agenda.length })
      )
    )
  }

  // The card's foot (.actions): your answer at the start, then Add to calendar, the
  // check-in and Join, the one that starts something, last
  const actions = h('div', { class: 'actions meeting-card__actions' })
  const answerable = item && !item.cancelled && !meeting.cancelled
  if (answerable) {
    actions.append(h('div', { class: 'actions__start' }, rsvp(item, { compact: true })))
  }
  if (item) {
    const add = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--sm btn--quiet meeting-card__add',
        'aria-haspopup': 'menu'
      },
      icon('calendarPlus'),
      t('Add to calendar')
    )
    add.addEventListener(
      'click',
      safely(() => calendarMenu(add, item, meeting))
    )
    actions.append(add)
  }
  if (answerable) {
    // A standup's check-in, from two days before it
    const checkin = attempt(
      () => (soon(item) ? checkinButton(item, { compact: true }) : null),
      null
    )
    if (checkin) actions.append(checkin)
    // Ask to join while the room's switch holds you; none in the minute after a denial
    const word = joinable(item) ? joinLabel(item.roomId, t('Join')) : null
    if (word !== null) {
      const go = h(
        'button',
        { type: 'button', class: 'btn btn--sm btn--join meeting-card__join' },
        icon('phone'),
        word
      )
      go.addEventListener(
        'click',
        safely(() => join(item))
      )
      actions.append(go)
    }
  }

  const head = h(
    'button',
    { type: 'button', class: 'meeting-card__open', disabled: !item },
    h('span', { class: 'meeting-card__mark', 'aria-hidden': 'true' }, icon('calendar')),
    h(
      'span',
      { class: 'meeting-card__text' },
      h('span', { class: 'meeting-card__title' + (cancelled ? ' is-cancelled' : '') }, title),
      h('span', { class: 'meeting-card__lines' }, ...lines)
    ),
    cancelled
      ? h('span', { class: 'chip meeting-card__pill' }, t('Cancelled'))
      : action === 'changed'
        ? h('span', { class: 'chip chip--accent meeting-card__pill' }, t('Changed'))
        : null
  )
  head.addEventListener(
    'click',
    safely(() => item && openDetail(item))
  )
  element.append(h('div', { class: 'meeting-card__box' }, by, head, actions))
  return element
}
