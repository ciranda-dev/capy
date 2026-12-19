// Find a time. The schedule dialog's Propose times sends a
// signed proposal: a meeting's fields and 2 to 8 times in the meeting's own time zone. It is not a
// meeting: it never shows in the calendar, reminds or rings. It is a card in the room, where
// everyone marks each time Yes, If needed or No (answers are named and seen by the room), and a
// row under "Waiting for a time" at the top of Upcoming, until its organizer picks one: then the
// usual meeting is written from it (the worker's pick-time) and the card says what was picked.
// Only the organizer picks; the organizer, the room's owner or an admin may call it off. No
// calendar is read anywhere, nothing leaves to the system. None of it in a secure room.
import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { fitLabel } from '../../ui/fit.js'
import { t, lang, clockLocale, capital } from '../../i18n.js'
import { getMe } from '../../me.js'
import { request } from '../../request.js'
import { attempt, report, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { proposalById, answerTimes, cancelProposal, openProposals } from '../../ballots.js'
import { h } from '../chat/dom.js'
import { Modal, modalHead, modalActions } from '../chat/modal.js'
import { showMenu } from '../chat/popups.js'
import { openVoters } from '../chat/roompoll.js'
import { rooms as chatRooms } from '../chat/state.js'
import { openEditor, lengthName, instantOf } from './editor.js'
import { openDetail, saneItems, faceOf } from './detail.js'
import { nameOf, myZone, cityOf, roomName, lockedOut } from './state.js'

const FACES = 6
const YES = 2
const MAYBE = 1
const NO = 0
let nextRef = 0
// Your marks on a proposal not sent yet: every time takes an answer, so they go to the room once
// each time still to come is marked. `${room}\n${proposal}` -> [level | null]
const drafts = new Map()

// When a proposed time is, as an instant (its date and time are the meeting's own zone's)
export function slotAt(proposal, slot) {
  return attempt(() => instantOf(slot.date, slot.time, proposal.tz), NaN)
}

// "Thu 12 Nov · 14:00", in this device's zone
export function slotWhen(proposal, slot) {
  const at = slotAt(proposal, slot)
  if (!Number.isFinite(at)) return slot.date + ' · ' + slot.time
  const day = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' })
  const clock = new Intl.DateTimeFormat(clockLocale, { hour: '2-digit', minute: '2-digit' })
  return capital(day.format(at)) + ' · ' + clock.format(at)
}

// "15:00 for Ana": the time where the organizer set it, when that zone tells another time
function theirTime(proposal, slot) {
  if (!proposal.tz || proposal.tz === myZone()) return ''
  const at = slotAt(proposal, slot)
  if (!Number.isFinite(at)) return ''
  const options = { hour: '2-digit', minute: '2-digit' }
  try {
    const theirs = new Intl.DateTimeFormat(clockLocale, { ...options, timeZone: proposal.tz })
    const ours = new Intl.DateTimeFormat(clockLocale, options)
    return theirs.format(at) === ours.format(at) ? '' : theirs.format(at)
  } catch {
    return ''
  }
}

function passed(proposal, slot, now) {
  const at = slotAt(proposal, slot)
  return Number.isFinite(at) && at <= now
}

// The times in the order the Pick menu offers them: most Yes, then most If needed, ties by date
// (a convenience: the organizer picks any)
function bestFirst(proposal) {
  return proposal.slots
    .map((slot, index) => ({ slot, index, counts: proposal.answers.counts[index] }))
    .sort(
      (a, b) =>
        b.counts[YES] * 2 + b.counts[MAYBE] - (a.counts[YES] * 2 + a.counts[MAYBE]) ||
        slotAt(proposal, a.slot) - slotAt(proposal, b.slot)
    )
}

// "3 yes · 1 if needed", the zero parts left out; "nobody yet"
function tallyOf(counts) {
  const parts = []
  if (counts[YES]) parts.push(t('{count} yes', { count: counts[YES] }))
  if (counts[MAYBE]) parts.push(t('{count} if needed', { count: counts[MAYBE] }))
  if (counts[NO]) parts.push(t('{count} no', { count: counts[NO] }))
  return parts.length ? parts.join(' · ') : t('nobody yet')
}

function capitalName(roomId, key) {
  return capital(nameOf(roomId, key))
}

// roomId, message ({ from, at, proposal: { id } }) → an <li>, always: a proposal this app can't
// draw is a line saying so
export function proposalCard(roomId, message) {
  try {
    return drawCard(roomId, message)
  } catch (err) {
    report(err)
    return brokenItem('li', 'meeting-card')
  }
}

function drawCard(roomId, message) {
  const id = typeof message?.proposal?.id === 'string' ? message.proposal.id : ''
  const proposal = id ? proposalById(roomId, id) : null
  const element = h('li', {
    class: 'meeting-card meeting-card--proposal',
    'aria-live': 'off',
    dataset: { proposal: id }
  })
  if (!proposal) {
    element.append(
      h(
        'div',
        { class: 'meeting-card__box' },
        h(
          'p',
          { class: 'meeting-card__by' },
          icon('calendar'),
          h(
            'span',
            {},
            t('{name} proposed times for a meeting', { name: capitalName(roomId, message.from) })
          )
        ),
        h('p', { class: 'meeting-card__gone' }, t('This proposal isn’t here yet.'))
      )
    )
    return element
  }
  const now = Date.now()
  const me = getMe()?.key
  const answers = proposal.answers
  const closed = answers.closed
  const picked = proposal.picked
  const cancelled = !!closed && picked === null
  const open = !closed
  const expired = open && proposal.slots.every((slot) => passed(proposal, slot, now))
  const organizer = proposal.organizer === me
  const room = chatRooms.get(roomId)
  const blocked =
    lockedOut(roomId) ||
    (room?.banned
      ? t('You can’t answer: you were removed from this room')
      : room?.chatMuted
        ? t('You can’t answer while you’re muted in this room')
        : null)
  if (cancelled) element.classList.add('meeting-card--cancelled')

  const by = h(
    'p',
    { class: 'meeting-card__by' },
    icon(cancelled ? 'x' : 'calendar'),
    h(
      'span',
      {},
      picked !== null
        ? t('{name} picked a time', { name: capitalName(roomId, proposal.organizer) })
        : cancelled
          ? t('{name} cancelled the proposal', {
              name: closed.by ? capitalName(roomId, closed.by) : t('Someone')
            })
          : t('{name} proposed times for a meeting', {
              name: capitalName(roomId, proposal.organizer)
            })
    )
  )
  const head = h(
    'div',
    { class: 'proposal__head' },
    h('span', { class: 'meeting-card__mark', 'aria-hidden': 'true' }, icon('calendar')),
    h(
      'span',
      { class: 'meeting-card__text' },
      h(
        'span',
        { class: 'meeting-card__title' + (cancelled ? ' is-cancelled' : ''), dir: 'auto' },
        proposal.title
      ),
      h(
        'span',
        { class: 'meeting-card__lines' },
        h(
          'span',
          { title: proposal.tz },
          icon('clock'),
          lengthName(proposal.minutes) + ' · ' + cityOf(proposal.tz)
        )
      )
    ),
    cancelled ? h('span', { class: 'chip meeting-card__pill' }, t('Cancelled')) : null
  )

  const lede = h(
    'p',
    { class: 'proposal__lede' },
    picked !== null
      ? t('Scheduled for {when}', { when: slotWhen(proposal, proposal.slots[picked]) })
      : cancelled
        ? t('Nothing was scheduled.')
        : expired
          ? t('All the proposed times have passed.')
          : organizer
            ? t('Mark the times that work for you. You pick the time.')
            : t(
                'Mark the times that work for you. {name} picks the time; your answers help them choose.',
                {
                  name: capitalName(roomId, proposal.organizer)
                }
              )
  )

  const key = roomId + '\n' + proposal.id
  const draft = open && !answers.mine ? drafts.get(key) || null : null
  const marks = answers.mine || draft || proposal.slots.map(() => null)
  const slots = h('ol', { class: 'proposal__slots' })
  proposal.slots.forEach((slot, index) => {
    const when = slotWhen(proposal, slot)
    const gone = passed(proposal, slot, now)
    const item = h('li', {
      class: [
        'proposal__slot',
        gone && open && 'is-past',
        picked === index && 'is-picked',
        picked !== null && picked !== index && 'is-faded'
      ]
        .filter(Boolean)
        .join(' ')
    })
    const theirs = theirTime(proposal, slot)
    item.append(
      h(
        'p',
        { class: 'proposal__when' },
        picked === index ? icon('checkCircle') : null,
        h('span', { class: 'proposal__day' }, when),
        theirs
          ? h(
              'span',
              { class: 'proposal__zone', title: proposal.tz },
              t('({time} for {organizer})', {
                time: theirs,
                organizer: capitalName(roomId, proposal.organizer)
              })
            )
          : null,
        gone && open ? h('span', { class: 'proposal__passed' }, t('· passed')) : null
      )
    )
    const off = !open || gone || !!blocked
    const seg = h('div', {
      class: 'seg sched-rsvp sched-rsvp--compact proposal__answer',
      role: 'radiogroup',
      'aria-label': t('{when}: does it work for you?', { when }),
      title: blocked || null
    })
    for (const [level, label] of [
      [YES, t('Yes')],
      [MAYBE, t('If needed')],
      [NO, t('No')]
    ]) {
      const on = marks[index] === level
      const button = h(
        'button',
        {
          type: 'button',
          role: 'radio',
          class: 'seg__item proposal__level',
          'aria-checked': String(on),
          disabled: off,
          dataset: { level: String(level), slot: String(index) }
        },
        label
      )
      button.addEventListener(
        'click',
        safely((event) => {
          event.stopPropagation()
          if (off || on) return
          mark(roomId, message, proposal, index, level, element)
        })
      )
      seg.append(button)
    }
    const counts = answers.counts[index]
    const row = h(
      'div',
      { class: 'proposal__row' },
      seg,
      h('span', { class: 'proposal__tally' }, tallyOf(counts))
    )
    const people = [
      ...answers.voters[index][YES],
      ...answers.voters[index][MAYBE],
      ...answers.voters[index][NO]
    ]
    if (people.length > 0) row.append(facesOf(roomId, proposal, index, when, people))
    item.append(row)
    slots.append(item)
  })

  const foot = h(
    'p',
    { class: 'proposal__foot' },
    picked !== null && closed
      ? t('Picked · {when}', { when: closedWhen(closed.at) })
      : cancelled
        ? t('Cancelled · {when}', { when: closedWhen(closed.at) })
        : t('{answered} of {total} answered, as far as this device knows', {
            answered: answers.voted,
            total: answers.voted + answers.missing
          })
  )
  const parts = [by, head, lede, slots]
  if (draft && open) {
    parts.push(
      h(
        'p',
        { class: 'proposal__draft' },
        t('Your answers go to the room once every time is marked')
      )
    )
  }
  parts.push(foot)
  const actions = actionsOf(roomId, message, proposal, { open, expired, organizer })
  if (actions) parts.push(actions)
  element.append(h('div', { class: 'meeting-card__box' }, ...parts))
  return element
}

function closedWhen(at) {
  if (!Number.isFinite(at) || at <= 0) return ''
  const day = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' })
  const clock = new Intl.DateTimeFormat(clockLocale, { hour: '2-digit', minute: '2-digit' })
  return t('{day}, {time}', { day: capital(day.format(at)), time: clock.format(at) })
}

// A mark on one time: once every time still to come is marked (the ones gone by taking No unless
// you said otherwise), your answers go to the room, one signed record, your newest counting; a
// change after that goes at once
function mark(roomId, message, proposal, index, level, card) {
  const key = roomId + '\n' + proposal.id
  const now = Date.now()
  const marks = [...(proposal.answers.mine || drafts.get(key) || proposal.slots.map(() => null))]
  marks[index] = level
  const ready = proposal.slots.every((slot, i) => marks[i] !== null || passed(proposal, slot, now))
  if (ready) {
    drafts.delete(key)
    answerTimes(
      roomId,
      proposal.id,
      marks.map((value) => (value === null ? NO : value))
    )
  } else {
    drafts.set(key, marks)
  }
  // the card shows the mark at once, the focus staying on it
  const next = proposalCard(roomId, message)
  if (card.isConnected) {
    card.replaceWith(next)
    next.querySelector(`.proposal__level[data-slot="${index}"][data-level="${level}"]`)?.focus()
  }
}

function facesOf(roomId, proposal, index, when, people) {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'proposal__faces',
      'aria-label': t('Who answered {when}: {count}', { when, count: people.length }),
      'aria-haspopup': 'dialog'
    },
    ...people.slice(0, FACES).map((key) => faceOf(roomId, key, 22)),
    people.length > FACES
      ? h('span', { class: 'proposal__more mono' }, t('+{count}', { count: people.length - FACES }))
      : null
  )
  button.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      const voters = proposal.answers.voters[index]
      const room = chatRooms.get(roomId)
      if (!room) return
      openVoters(
        button,
        t('Who answered {when}', { when }),
        [
          { heading: t('Yes'), people: voters[YES] },
          { heading: t('If needed'), people: voters[MAYBE] },
          { heading: t('No'), people: voters[NO] }
        ],
        room
      )
    })
  )
  return button
}

// The card's foot: for the organizer Pick a time and Cancel proposal (Propose again once every
// time has passed), Open the meeting once one is picked, and your answers to take back
function actionsOf(roomId, message, proposal, { open, expired, organizer }) {
  const row = h('div', { class: 'actions proposal__actions' })
  if (open && proposal.answers.mine) {
    const back = h(
      'button',
      { type: 'button', class: 'btn btn--sm btn--quiet proposal__back' },
      t('Take back my answers')
    )
    back.addEventListener(
      'click',
      safely(() => answerTimes(roomId, proposal.id, []))
    )
    row.append(h('div', { class: 'actions__start' }, back))
  }
  if (open && organizer && expired) {
    const again = h(
      'button',
      { type: 'button', class: 'btn btn--sm proposal__again' },
      t('Propose again')
    )
    again.addEventListener(
      'click',
      safely(() =>
        openEditor({
          roomId,
          mode: 'propose',
          seed: {
            title: proposal.title,
            minutes: proposal.minutes,
            description: proposal.description,
            agenda: proposal.agenda,
            tz: proposal.tz,
            template: proposal.template
          }
        })
      )
    )
    row.append(again)
  }
  if (open && proposal.mayCancel) {
    const cancel = h(
      'button',
      { type: 'button', class: 'btn btn--sm btn--quiet proposal__cancel' },
      t('Cancel proposal')
    )
    cancel.addEventListener(
      'click',
      safely(() => confirmCancel(roomId, proposal))
    )
    row.append(cancel)
  }
  if (open && proposal.mayPick && !expired) {
    const pick = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--primary btn--sm proposal__pick',
        'aria-haspopup': 'menu'
      },
      t('Pick a time'),
      icon('chevronDown')
    )
    pick.addEventListener(
      'click',
      safely((event) => {
        event.stopPropagation()
        pickMenu(pick, roomId, proposal)
      })
    )
    row.append(pick)
  }
  if (proposal.picked !== null) {
    const item = saneItems().find(
      (entry) => entry.roomId === roomId && entry.meetingId === proposal.id
    )
    if (item) {
      const go = h('button', { type: 'button', class: 'btn btn--sm' }, t('Open the meeting'))
      go.addEventListener(
        'click',
        safely(() => openDetail(item))
      )
      row.append(go)
    }
  }
  return row.children.length > 0 ? row : null
}

function pickMenu(anchor, roomId, proposal) {
  const now = Date.now()
  showMenu(
    anchor,
    bestFirst(proposal).map(({ slot, index, counts }) => {
      const when = slotWhen(proposal, slot)
      return {
        label: t('{when} · {yes} yes · {ifNeeded} if needed', {
          when,
          yes: counts[YES],
          ifNeeded: counts[MAYBE]
        }),
        disabled: passed(proposal, slot, now) ? t('This time has passed') : null,
        run: () => confirmPick(roomId, proposal, index)
      }
    }),
    { className: 'proposal__menu' }
  )
}

function confirmPick(roomId, proposal, index) {
  const when = slotWhen(proposal, proposal.slots[index])
  const ref = 'pick:' + ++nextRef
  const modal = new Modal({ label: t('Pick {when}?', { when }) })
  const error = h('p', { class: 'input-hint is-invalid modal__error', role: 'alert' })
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  const label = fitLabel([t('Schedule it'), t('Scheduling…')])
  const go = h('button', { type: 'button', class: 'btn btn--primary', autofocus: true })
  go.append(label.element)
  cancel.addEventListener('click', () => modal.close())
  go.addEventListener(
    'click',
    safely(async () => {
      if (go.disabled) return
      go.disabled = true
      error.textContent = ''
      label.show(t('Scheduling…'))
      try {
        await request(
          'pick-time',
          { roomId, proposalId: proposal.id, slot: index, ref },
          'time-picked',
          (message) => message.ref === ref,
          20000
        )
        modal.close()
      } catch (err) {
        go.disabled = false
        label.show(t('Schedule it'))
        error.textContent = t('Couldn’t pick the time: {reason}', { reason: err.message })
      }
    })
  )
  modal.open(
    h(
      'div',
      { class: 'modal__form' },
      modalHead(
        t('Pick {when}?', { when }),
        t(
          'The meeting is scheduled at this time for everyone in the room, with the title and agenda you proposed. The proposal closes.'
        )
      ),
      h(
        'p',
        { class: 'modal__note' },
        t('People on a Capy before 1.0.21 or a phone before 0.0.11 see the meeting from now on.')
      ),
      error,
      modalActions(cancel, go)
    )
  )
}

function confirmCancel(roomId, proposal) {
  const modal = new Modal({ label: t('Cancel this proposal?') })
  // A destructive dialog: the way out has the focus, never the danger button
  const keep = h(
    'button',
    { type: 'button', class: 'btn btn--quiet', autofocus: true },
    t('Keep it')
  )
  const go = h('button', { type: 'button', class: 'btn btn--danger' }, t('Cancel proposal'))
  keep.addEventListener('click', () => modal.close())
  go.addEventListener(
    'click',
    safely(() => {
      cancelProposal(roomId, proposal.id)
      modal.close()
    })
  )
  modal.open(
    h(
      'div',
      { class: 'modal__form modal__form--delete' },
      modalHead(
        t('Cancel this proposal?'),
        t('Nobody can answer it once it’s cancelled; nothing is scheduled.')
      ),
      modalActions(keep, go)
    )
  )
}

// The section at the top of Upcoming: a row per open proposal in any room, with Answer (Pick a
// time for its organizer), which opens the room at its card. Null when there is none. Not in the
// month calendar: nothing has a date yet
export function waitingSection() {
  const open = openProposals()
  if (open.length === 0) return null
  const me = getMe()?.key
  const rows = open.map(({ roomId, proposal }) =>
    attempt(
      () => waitingRow(roomId, proposal, proposal.organizer === me),
      brokenItem('li', 'upcoming-row')
    )
  )
  return h(
    'section',
    { class: 'upcoming__group upcoming__group--proposals' },
    h(
      'h3',
      { class: 'upcoming__group-title' },
      t('Waiting for a time'),
      h('span', { class: 'mono' }, String(open.length))
    ),
    h('ol', { class: 'upcoming__rows' }, ...rows)
  )
}

function waitingRow(roomId, proposal, organizer) {
  const count = proposal.slots.length
  const element = h('li', { class: 'upcoming-row upcoming-row--proposal' })
  const text = h(
    'span',
    { class: 'upcoming-row__text' },
    h(
      'span',
      { class: 'upcoming-row__title' },
      h('span', { class: 'upcoming-row__name', dir: 'auto' }, proposal.title)
    ),
    h(
      'span',
      { class: 'upcoming-row__meta' },
      h('span', { class: 'upcoming-row__room' }, roomName(roomId)),
      ' · ' + t('{count} times · {answered} answered', { count, answered: proposal.answers.voted })
    )
  )
  const go = h(
    'button',
    { type: 'button', class: 'btn btn--sm' + (organizer ? ' btn--primary' : '') },
    organizer ? t('Pick a time') : t('Answer')
  )
  go.addEventListener(
    'click',
    safely(() => showInRoom(roomId, proposal.id))
  )
  element.append(
    h('span', { class: 'upcoming-row__time', 'aria-hidden': 'true' }, icon('calendar')),
    text,
    h('span', { class: 'actions upcoming-row__actions' }, go)
  )
  return element
}

function showInRoom(roomId, proposalId) {
  const message = chatRooms.get(roomId)?.history.find((item) => item.proposal?.id === proposalId)
  events.emit('show-message', { roomId, id: message?.id || null })
}

// "Picked from 3 proposed times", with the times in its title, for a meeting a proposal made
export function pickedFrom(roomId, meetingId) {
  const proposal = proposalById(roomId, meetingId)
  if (!proposal || proposal.picked === null) return null
  return {
    text: t('Picked from {count} proposed times', { count: proposal.slots.length }),
    title: proposal.slots.map((slot) => slotWhen(proposal, slot)).join('\n')
  }
}
