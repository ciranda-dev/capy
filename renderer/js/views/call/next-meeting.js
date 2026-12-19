// The next meeting, from where a call ends: what was left undiscussed goes on the
// next occurrence of a repeating meeting, and "Schedule the next one" opens the schedule dialog with the
// same agenda and the people who came. Only the meeting's organizer or the room's owner changes
// a meeting (apply checks it), so the first is offered to them; for anyone else the leftovers
// wait in the next occurrence's "Last time", where anyone in the call can add them to the agenda.
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { toast } from '../../ui/toast.js'
import { meetingOf, repeats, upcomingItems } from '../schedule/state.js'
import { t, clockLocale, capital } from '../../i18n.js'

const MAX_AGENDA = 30
const DAY = 24 * 60 * 60 * 1000

// The meeting's occurrence after `occurrence` that this person can put items on: a repeating
// meeting they organize (or own the room of) and a next occurrence that isn't cancelled. Returns
// { meeting, next } or null
export function nextToEdit(roomId, meetingId, occurrence) {
  const meeting = meetingId ? meetingOf(roomId, meetingId) : null
  if (!meeting || !repeats(meeting) || !meeting.canEdit) return null
  const next = upcomingItems().find(
    (item) =>
      item.roomId === roomId &&
      item.meetingId === meetingId &&
      !item.cancelled &&
      item.occurrence > occurrence
  )
  return next ? { meeting, next } : null
}

// Agenda items as the schedule keeps them: a fresh id each, no progress
export function plainItems(items) {
  return items.map((item) => ({
    id: Math.random().toString(36).slice(2, 10),
    title: item.title,
    minutes: item.minutes || 0,
    owner: item.owner || null,
    notes: item.notes || ''
  }))
}

// Puts items on the agenda of the next occurrence, the ones whose title is not there already.
// Returns whether it asked the worker to
export function putOnNext(roomId, meetingId, occurrence, items) {
  const found = nextToEdit(roomId, meetingId, occurrence)
  if (!found) return false
  const { meeting, next } = found
  const current = (next.agenda ?? meeting.agenda ?? []).map(
    ({ id, title, minutes, owner, notes }) => ({ id, title, minutes, owner, notes: notes || '' })
  )
  const taken = new Set(current.map((item) => item.title.trim().toLowerCase()))
  const fresh = plainItems(items.filter((item) => !taken.has(item.title.trim().toLowerCase())))
  if (fresh.length === 0) {
    toast(t('Already on the next meeting’s agenda'))
    return true
  }
  const agenda = [...current, ...fresh].slice(0, MAX_AGENDA)
  bus.send('edit-occurrence', {
    roomId,
    meetingId,
    occurrence: next.occurrence,
    change: { agenda }
  })
  toast(t('Put on the agenda of {date}', { date: dayText(next.occurrence) }))
  return true
}

// Opens the schedule dialog for the next one: the same title, length and kind, a week later at
// the same time, with the same agenda (the ones nobody got to added last) and the people who
// came in its description. seed: { title, minutes, template, date, time, tz, agenda, people }
export function scheduleNext(roomId, seed) {
  const { people = [], ...rest } = seed
  const description = people.length > 0 ? t('With {names}', { names: list(people) }) : ''
  events.emit('schedule-meeting', {
    roomId,
    seed: { ...rest, agenda: plainItems(rest.agenda || []), description }
  })
}

// A date a week on from YYYY-MM-DD, or null
export function weekAfter(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return null
  const [y, m, d] = day.split('-').map(Number)
  const next = new Date(Date.UTC(y, m - 1, d) + 7 * DAY)
  return next.toISOString().slice(0, 10)
}

function dayText(day) {
  const [y, m, d] = day.split('-').map(Number)
  return capital(
    new Date(y, m - 1, d).toLocaleDateString(clockLocale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short'
    })
  )
}

function list(names) {
  try {
    return new Intl.ListFormat(clockLocale, { style: 'long', type: 'conjunction' }).format(names)
  } catch {
    return names.join(', ')
  }
}
