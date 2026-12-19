import * as bus from '../../bus.js'
import { getMe } from '../../me.js'
import { toast } from '../../ui/toast.js'
import { t } from '../../i18n.js'
import { attempt, each, listOf, numberOf, safely, textOf } from '../../safe.js'
import { meetingOf, person, DAY } from './state.js'
import { TEXT } from '../../limits.js'

export const MAX_FIELD = TEXT.checkin.max

export const MAX_LINES = TEXT.checkin.lines

export const AHEAD = 2 * DAY

const MAX_ENTRIES = 500

const MAX_PEOPLE = 200

export const MAX_SHOWN_LINES = 50

export const MAX_TEXT = 4 * MAX_FIELD

export const FIELDS = [
  ['yesterday', () => t('Yesterday')],
  ['today', () => t('Today')],
  ['blockers', () => t('Blockers')]
]

const rooms = new Map()

const listeners = new Set()

export const asked = new Set()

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
  for (const fn of [...listeners]) attempt(fn)
}

export function offers(item) {
  return !!item && item.template === 'standup' && !item.cancelled
}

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

export function ordered(roomId, filled) {
  const label = (key) => textOf(person(roomId, key).name, 100).toLocaleLowerCase()
  return [...filled.keys()].sort((a, b) => label(a).localeCompare(label(b)) || (a < b ? -1 : 1))
}
