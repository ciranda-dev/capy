// One occurrence of a meeting, in full: when (yours, and the organizer's zone when it differs), how
// it repeats, the description, the agenda with its minutes and owners, who's going, and what you
// can do: answer, join, add it to your calendar, copy it, and, for the organizer or the room's
// owner, change or cancel it. Opened from Upcoming, a card in the room or the chip in the room's
// header.
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { h, personAvatar } from '../chat/dom.js'
import { Modal } from '../chat/modal.js'
import { showMenu } from '../chat/popups.js'
import { openEditor, lengthName } from './editor.js'
import { offers, checkinButton } from './checkin.js'
import { canPrepare, openPrepare } from './prepare.js'
import { t, liveWords } from '../../i18n.js'
import { attempt, each, listOf, numberOf, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import {
  roomMeetings,
  upcomingItems,
  roomName,
  person,
  nameOf,
  when,
  zoneNote,
  repeats,
  repeatLabel,
  joinable,
  isOn,
  relative,
  answer,
  answersOf,
  agendaMinutes,
  join,
  saveIcs,
  detailsText,
  onChange,
  lockedOut
} from './state.js'
import { joinLabel } from '../call/asks.js'
import { pickedFrom } from './proposal.js'

const ANSWERS = liveWords(() => [
  ['yes', t('Going')],
  ['maybe', t('Maybe')],
  ['no', t("Can't")]
])

// ---- What a peer's meeting may look like. The worker's occurrences and meetings come from signed
// records of other people's apps: every field is read as the type it should be, and one that
// isn't a meeting at all throws, so whoever draws it can put a line saying so in its place.

const FIRST_TIME = 0 // 1970 …
const LAST_TIME = 253402300799000 // … to the end of 9999: the times a date can say
const DATE = /^\d{4}-\d{2}-\d{2}$/

function validTime(value) {
  if (typeof value !== 'number' || !(value >= FIRST_TIME && value <= LAST_TIME)) {
    throw new RangeError('a meeting has no valid time')
  }
  return value
}

function agendaEntries(raw) {
  return each(listOf(raw), (entry) => {
    if (!entry || typeof entry !== 'object') throw new TypeError('an agenda item is not an object')
    return {
      ...entry,
      title: textOf(entry.title, 300),
      notes: textOf(entry.notes, 2000),
      owner: textOf(entry.owner, 300),
      minutes: Math.max(0, numberOf(entry.minutes, 0))
    }
  })
}

// An occurrence (as `upcoming` lists them) as this app can trust it, or a throw
export function saneItem(raw) {
  if (!raw || typeof raw !== 'object') throw new TypeError('a meeting is not an object')
  const start = validTime(raw.start)
  const end = validTime(raw.end)
  const rsvps = {}
  if (raw.rsvps && typeof raw.rsvps === 'object' && !Array.isArray(raw.rsvps)) {
    for (const [key, value] of Object.entries(raw.rsvps).slice(0, 1000)) {
      // an answer this app doesn't know is no answer
      if (value === 'yes' || value === 'maybe' || value === 'no') {
        Object.defineProperty(rsvps, key.slice(0, 300), {
          value,
          enumerable: true,
          configurable: true,
          writable: true
        })
      }
    }
  }
  return {
    ...raw,
    start,
    end,
    title: textOf(raw.title, 300),
    description: textOf(raw.description, 5000),
    minutes: Math.max(0, numberOf(raw.minutes, 0)),
    roomId: textOf(raw.roomId, 300),
    meetingId: textOf(raw.meetingId, 300),
    occurrence: textOf(raw.occurrence, 300),
    organizer: textOf(raw.organizer, 300),
    tz: textOf(raw.tz, 100),
    callId: textOf(raw.callId, 300) || null,
    cancelled: !!raw.cancelled,
    changed: !!raw.changed,
    answer:
      raw.answer === 'yes' || raw.answer === 'maybe' || raw.answer === 'no' ? raw.answer : null,
    rsvps,
    agenda: agendaEntries(raw.agenda)
  }
}

// A meeting (the series) as this app can trust it, or a throw
export function saneMeeting(raw) {
  if (!raw || typeof raw !== 'object') throw new TypeError('a meeting is not an object')
  const repeat = raw.repeat && typeof raw.repeat === 'object' ? raw.repeat : {}
  const until = typeof repeat.until === 'string' ? repeat.until : ''
  return {
    ...raw,
    id: textOf(raw.id, 300),
    title: textOf(raw.title, 300),
    date: DATE.test(raw.date) ? raw.date : '1970-01-01',
    cancelled: !!raw.cancelled,
    canEdit: !!raw.canEdit,
    repeat: {
      ...repeat,
      freq: textOf(repeat.freq, 40),
      days: listOf(repeat.days).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
      until: DATE.test(until) && !Number.isNaN(new Date(until).getTime()) ? until : ''
    },
    agenda: agendaEntries(raw.agenda)
  }
}

// Every occurrence that is one: a record that isn't is left out (and reported)
export function saneItems() {
  return each(upcomingItems(), saneItem)
}

// A room's meeting by id, as this app can trust it, or null
export function meetingFor(roomId, meetingId) {
  const found = listOf(roomMeetings(roomId)).find((meeting) => meeting?.id === meetingId)
  return found ? attempt(() => saneMeeting(found), null) : null
}

// One person's face for a list (a name and a look a peer chose, read as text and a number)
export function faceOf(roomId, key, size) {
  return attempt(() => {
    const who = person(roomId, textOf(key, 300))
    return personAvatar({
      key: textOf(who.key, 300),
      name: textOf(who.name, 100) || textOf(who.tag, 20),
      look: Number.isInteger(who.look) ? who.look : 0,
      size
    })
  }, null)
}

// A name for a list: "You", the person's name or #tag
function whoName(roomId, key) {
  const who = person(roomId, textOf(key, 300))
  return who.me ? t('You') : textOf(who.name, 100) || '#' + textOf(who.tag, 20)
}

export function openDetail(raw) {
  let item
  try {
    item = saneItem(raw)
  } catch (err) {
    // not a meeting this app can show: say so, with a way out
    report(err)
    const gone = new Modal({ label: t("This part couldn't be shown.") })
    const close = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Close'))
    close.addEventListener('click', () => gone.close())
    gone.open(brokenItem('div', 'sched-detail__broken'), close)
    return
  }
  const modal = new Modal({ label: item.title, onClose: () => off() })
  modal.dialog.classList.add('sched-detail')
  let current = item
  const off = onChange(() => {
    const again = saneItems().find(
      (one) =>
        one.roomId === item.roomId &&
        one.meetingId === item.meetingId &&
        one.occurrence === item.occurrence
    )
    current = again || current
    if (modal.isOpen) modal.dialog.replaceChildren(...render())
  })
  modal.open(...render())

  // The dialog always shows something: its parts, or a line saying one couldn't be shown
  function render() {
    try {
      return draw()
    } catch (err) {
      report(err)
      const close = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Close'))
      close.addEventListener('click', () => modal.close())
      return [brokenItem('div', 'sched-detail__broken'), close]
    }
  }

  function draw() {
    const meeting = meetingFor(current.roomId, current.meetingId)
    const now = Date.now()
    const head = h(
      'header',
      { class: 'sched-detail__head' },
      h(
        'span',
        { class: 'sched-detail__eyebrow mono' },
        isOn(current, now)
          ? current.callId
            ? t('ON NOW')
            : t('SCHEDULED NOW')
          : current.cancelled
            ? t('CANCELLED')
            : textOf(relative(current, now), 100).toUpperCase()
      ),
      h(
        'h2',
        { class: 'sched-detail__title' + (current.cancelled ? ' is-cancelled' : '') },
        current.title
      ),
      h(
        'p',
        { class: 'sched-detail__when' },
        icon('clock'),
        h('span', {}, when(current) + ' · ' + lengthName(current.minutes))
      )
    )
    const note = zoneNote(current)
    if (note) head.append(h('p', { class: 'sched-detail__zone' }, icon('globe'), note))
    if (meeting && repeats(meeting)) {
      head.append(
        h(
          'p',
          { class: 'sched-detail__zone' },
          icon('repeat'),
          attempt(() => repeatLabel(meeting), '')
        )
      )
    }
    // a meeting made from proposed times says so, the times in its tooltip
    const fromProposal = attempt(() => pickedFrom(current.roomId, current.meetingId), null)
    if (fromProposal) {
      head.append(
        h(
          'p',
          { class: 'sched-detail__zone sched-detail__picked', title: fromProposal.title },
          icon('calendar'),
          fromProposal.text
        )
      )
    }
    head.append(
      h(
        'p',
        { class: 'sched-detail__zone sched-detail__room' },
        icon('users'),
        t('In {room} · organized by {name}', {
          room: roomName(current.roomId),
          name: textOf(nameOf(current.roomId, current.organizer), 200)
        })
      )
    )
    const close = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--icon btn--quiet sched-detail__close',
        'aria-label': t('Close'),
        title: t('Close')
      },
      icon('x')
    )
    close.addEventListener(
      'click',
      safely(() => modal.close())
    )

    const body = h('div', { class: 'sched-detail__body' })
    if (current.description) {
      body.append(h('p', { class: 'sched-detail__description' }, current.description))
    }
    const broken = () => brokenItem('div', 'sched-detail__section')
    if (current.agenda.length) body.append(attempt(() => agendaList(current), null) || broken())
    body.append(attempt(() => peopleOf(current), null) || broken())

    // the dialog's foot (.actions): your answer at the start, the rest at the end with Join, the
    // one that starts the call, last
    const actions = h('div', { class: 'actions sched-detail__actions' })
    if (!current.cancelled) actions.append(h('div', { class: 'actions__start' }, rsvp(current)))
    // one More for the rest: the details on the clipboard, the calendar file and, for the
    // organizer, Edit and Cancel. Join is the one primary, Prepare me beside it
    const more = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--icon btn--quiet sched-detail__more',
        'aria-haspopup': 'menu',
        'aria-label': t('More'),
        title: t('More')
      },
      icon('more')
    )
    more.addEventListener(
      'click',
      safely(() =>
        showMenu(
          more,
          [
            ...calendarEntries(current, meeting),
            ...manageEntries(current, meeting, {
              edit: () => {
                modal.close()
                openEditor({ roomId: current.roomId, meeting, item: current })
              }
            })
          ],
          { align: 'end' }
        )
      )
    )
    actions.append(more)
    const checkin = attempt(() => (offers(current) ? checkinButton(current) : null), null)
    if (checkin) actions.append(checkin)
    // the last time, what is open and what came since, before the meeting
    if (attempt(() => canPrepare(current), false)) {
      const prepare = h(
        'button',
        {
          type: 'button',
          class: 'btn btn--quiet sched-detail__prepare',
          'aria-haspopup': 'dialog'
        },
        icon('sparkle'),
        t('Prepare me')
      )
      prepare.addEventListener(
        'click',
        safely(() => openPrepare(current))
      )
      actions.append(prepare)
    }
    // Ask to join while the room's switch holds you; none in the minute after a denial
    const word = joinable(current, now) ? joinLabel(current.roomId, t('Join')) : null
    if (word !== null) {
      const go = h(
        'button',
        { type: 'button', class: 'btn btn--join sched-join' },
        icon('phone'),
        word
      )
      go.addEventListener(
        'click',
        safely(() => {
          modal.close()
          join(current)
        })
      )
      actions.append(go)
    }

    return [close, head, body, actions]
  }
}

// Going / Maybe / Can't, yours, on this occurrence. In a room this device can't write in yet,
// they're off and say why, instead of failing when clicked
export function rsvp(raw, { compact = false } = {}) {
  let item
  try {
    item = saneItem(raw)
  } catch (err) {
    report(err)
    return brokenItem('div', 'sched-rsvp')
  }
  const locked = lockedOut(item.roomId)
  // a choice of three with one on (.seg): the one picked says it by its fill, with no mark of its
  // own, so the three keep their widths whichever is picked
  const group = h('div', {
    class: 'seg sched-rsvp' + (compact ? ' sched-rsvp--compact' : ''),
    role: 'radiogroup',
    'aria-label': t('Are you going?'),
    title: locked
  })
  for (const [value, label] of ANSWERS) {
    const on = item.answer === value
    const button = h(
      'button',
      {
        type: 'button',
        role: 'radio',
        class: 'seg__item sched-rsvp__btn',
        'aria-checked': String(on),
        disabled: !!locked,
        dataset: { answer: value }
      },
      label
    )
    button.addEventListener(
      'click',
      safely((event) => {
        event.stopPropagation()
        if (!on) answer(item, value)
      })
    )
    group.append(button)
  }
  return group
}

export function calendarMenu(anchor, raw, meeting) {
  attempt(() => {
    const item = saneItem(raw)
    showMenu(anchor, calendarEntries(item, meeting ? saneMeeting(meeting) : meeting), {
      align: 'end'
    })
  })
}

// The calendar file (every one or only this one of a repeating meeting) and the details copied
function calendarEntries(item, meeting) {
  const save = (occurrence) => () => {
    saveIcs(item.roomId, item.meetingId, occurrence, item.title).catch((err) => {
      report(err)
      toast(t("Couldn't make the calendar file"))
    })
  }
  const entries = []
  if (meeting && repeats(meeting)) {
    entries.push({ label: t('Every one (.ics)'), run: save(null) })
    entries.push({ label: t('Only this one (.ics)'), run: save(item.occurrence) })
  } else {
    entries.push({ label: t('Download .ics'), run: save(null) })
  }
  entries.push({
    label: t('Copy details'),
    run: async () => {
      try {
        await navigator.clipboard.writeText(detailsText(item, meeting))
        toast(t('Meeting details copied'))
      } catch (err) {
        report(err)
        toast(t("Couldn't copy the details"))
      }
    }
  })
  return entries
}

function agendaList(item) {
  const total = agendaMinutes(item.agenda)
  const list = h('ol', { class: 'sched-detail__agenda' })
  list.append(
    ...each(
      item.agenda,
      (entry, i) => {
        const owner = entry.owner ? faceOf(item.roomId, entry.owner, 20) : null
        return h(
          'li',
          {},
          h('span', { class: 'sched-detail__n mono' }, String(i + 1)),
          h(
            'span',
            { class: 'sched-detail__item' },
            h('span', { class: 'sched-detail__item-title' }, entry.title),
            entry.notes ? h('span', { class: 'sched-detail__item-notes' }, entry.notes) : null
          ),
          owner
            ? h(
                'span',
                { class: 'chip sched-detail__owner-chip' },
                owner,
                whoName(item.roomId, entry.owner)
              )
            : null,
          entry.minutes
            ? h(
                'span',
                { class: 'sched-detail__min mono' },
                t('{count} min', { count: entry.minutes })
              )
            : null
        )
      },
      () => brokenItem('li')
    )
  )
  return h(
    'section',
    { class: 'sched-detail__section' },
    h(
      'h3',
      {},
      icon('agenda'),
      t('Agenda'),
      h(
        'span',
        { class: 'sched-detail__total mono' + (total > item.minutes ? ' is-over' : '') },
        t('{total} of {length} min', { total, length: item.minutes })
      )
    ),
    list
  )
}

function peopleOf(item) {
  const answers = answersOf(item)
  const section = h('section', { class: 'sched-detail__section' })
  const count = answers.yes.length
  section.append(
    h(
      'h3',
      {},
      icon('users'),
      count === 0
        ? t('Nobody answered yet')
        : count === 1
          ? t('1 going')
          : t('{count} going', { count }),
      answers.maybe.length
        ? h(
            'span',
            { class: 'sched-detail__total' },
            t('{count} maybe', { count: answers.maybe.length })
          )
        : null
    )
  )
  const list = h('ul', { class: 'sched-detail__people' })
  for (const [value, label] of ANSWERS) {
    list.append(
      ...each(
        answers[value],
        (key) =>
          h(
            'li',
            {},
            faceOf(item.roomId, key, 26),
            h('span', {}, whoName(item.roomId, key)),
            key === item.organizer
              ? h('span', { class: 'sched-detail__badge' }, t('Organizer'))
              : null,
            h('span', { class: 'sched-detail__answer sched-detail__answer--' + value }, label)
          ),
        () => brokenItem('li')
      )
    )
  }
  if (list.children.length) section.append(list)
  return section
}

// The organizer's actions from elsewhere (a row's menu): details, edit, cancel, and the calendar's
// (a row has one More)
export function manageMenu(anchor, raw) {
  attempt(() => {
    const item = saneItem(raw)
    const meeting = meetingFor(item.roomId, item.meetingId)
    showMenu(
      anchor,
      [
        { label: t('Details'), run: () => openDetail(item) },
        ...calendarEntries(item, meeting),
        ...manageEntries(item, meeting, {
          edit: () => openEditor({ roomId: item.roomId, meeting, item })
        })
      ],
      { align: 'end' }
    )
  })
}

// Edit and Cancel, for the meeting's organizer only, after a line
function manageEntries(item, meeting, { edit }) {
  const entries = []
  if (meeting?.canEdit) {
    entries.push({ separator: true })
    entries.push({ label: t('Edit'), className: 'sched-menu__edit', run: edit })
    if (!item.cancelled) {
      if (repeats(meeting)) {
        entries.push({
          label: t('Cancel this one'),
          danger: true,
          run: () =>
            bus.send('cancel-meeting', {
              roomId: item.roomId,
              meetingId: item.meetingId,
              occurrence: item.occurrence
            })
        })
      }
      entries.push({
        label: repeats(meeting) ? t('Cancel every one') : t('Cancel meeting'),
        danger: true,
        run: () => bus.send('cancel-meeting', { roomId: item.roomId, meetingId: item.meetingId })
      })
    }
  }
  return entries
}
