// The check-ins the worker sends, as this window holds them, and what they say of a standup
import * as bus from '../../bus.js'
import { getMe } from '../../me.js'
import { toast } from '../../ui/toast.js'
import { t } from '../../i18n.js'
import { attempt, each, listOf, numberOf, safely, textOf } from '../../safe.js'
import { meetingOf, person, DAY } from './state.js'
import { TEXT } from '../../limits.js'

export const MAX_FIELD = TEXT.checkin.max // the worker's (limits.js), as apply takes it

export const MAX_LINES = TEXT.checkin.lines

export const AHEAD = 2 * DAY // how long before a standup its check-in is offered

const MAX_ENTRIES = 500 // check-ins kept of a room (the worker sends far fewer)

const MAX_PEOPLE = 200 // people said to be going, read from a meeting

export const MAX_SHOWN_LINES = 50

export const MAX_TEXT = 4 * MAX_FIELD // a field of a check-in as this window holds it, longer is cut

export const FIELDS = [
  ['yesterday', () => t('Yesterday')],
  ['today', () => t('Today')],
  ['blockers', () => t('Blockers')]
]

const rooms = new Map() // room id -> { entries, closed }, as workers/lib/account.js getCheckins

const listeners = new Set()

export const asked = new Set() // 'room:meeting@date:key:text' of the blockers made a task, until the worker says

// signed records of other people's apps: every field read as the type it should be, or a throw
function saneEntry(raw) {
  if (!raw || typeof raw !== 'object') throw new TypeError('a check-in is not an object')
  return {
    ...raw,
    meetingId: textOf(raw.meetingId, 300),
    occurrence: textOf(raw.occurrence, 300),
    key: textOf(raw.key, 300),
    yesterday: textOf(raw.yesterday, MAX_TEXT),
    today: textOf(raw.today, MAX_TEXT),
    blockers: textOf(raw.blockers, MAX_TEXT),
    at: numberOf(raw.at, 0),
    made: listOf(raw.made).slice(0, MAX_SHOWN_LINES)
  }
}

bus.on(
  'checkins',
  safely(({ roomId, entries, closed }) => {
    if (typeof roomId !== 'string') return
    rooms.set(roomId, {
      entries: each(listOf(entries).slice(0, MAX_ENTRIES), saneEntry),
      closed: listOf(closed)
        .filter((ref) => typeof ref === 'string')
        .slice(0, MAX_ENTRIES)
    })
    changed()
  })
)
// A blocker the worker could not make a task: the sentence says why
bus.on(
  'error',
  safely(({ request, message }) => {
    if (request !== 'make-blocker-task') return
    asked.clear()
    toast(t(textOf(message, 300)))
    changed()
  })
)
bus.on(
  'room-left',
  safely(({ roomId }) => {
    rooms.delete(roomId)
    changed()
  })
)

export function onCheckins(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function changed() {
  // A listener that throws is reported once; the others still hear it
  for (const fn of [...listeners]) attempt(fn)
}

export function offers(item) {
  return !!item && item.template === 'standup' && !item.cancelled
}

// from two days before until the occurrence is over
export function soon(item, now = Date.now()) {
  return offers(item) && (!!item.callId || (item.start - now <= AHEAD && item.end > now - DAY))
}

export function entriesOf(roomId, meetingId, occurrence) {
  const found = listOf(rooms.get(roomId)?.entries)
  return found.filter((entry) => entry?.meetingId === meetingId && entry.occurrence === occurrence)
}

export function isFilled(entry) {
  return FIELDS.some(([field]) => typeof entry?.[field] === 'string' && entry[field] !== '')
}

export function isClosed(roomId, meetingId, occurrence) {
  return !!rooms.get(roomId)?.closed.includes(meetingId + '@' + occurrence)
}

export function progress(roomId, meetingId, occurrence) {
  const filled = new Map()
  for (const entry of entriesOf(roomId, meetingId, occurrence)) {
    if (isFilled(entry)) filled.set(entry.key, entry)
  }
  // rsvps are a peer's record too: only an own list counts, and 'constructor' is no date
  const all = meetingOf(roomId, meetingId)?.rsvps
  const some =
    all && typeof all === 'object' && Object.hasOwn(all, occurrence) ? all[occurrence] : null
  const answers = some && typeof some === 'object' ? some : {}
  const going = Object.keys(answers)
    .filter((key) => answers[key] === 'yes')
    .slice(0, MAX_PEOPLE)
  const waiting = going.filter((key) => !filled.has(key))
  return { filled, going, waiting, complete: going.length > 0 && waiting.length === 0 }
}

export function mineOf(roomId, meetingId, occurrence) {
  const me = getMe()
  return me ? entriesOf(roomId, meetingId, occurrence).find((e) => e.key === me.key) : null
}

// in an order that doesn't change as answers come: by name
export function ordered(roomId, filled) {
  const label = (key) => textOf(person(roomId, key).name, 100).toLocaleLowerCase()
  return [...filled.keys()].sort((a, b) => label(a).localeCompare(label(b)) || (a < b ? -1 : 1))
}
