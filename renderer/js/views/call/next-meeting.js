import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { toast } from '../../ui/toast.js'
import { meetingOf, repeats, upcomingItems } from '../schedule/state.js'
import { t, clockLocale, capital } from '../../i18n.js'

const MAX_AGENDA = 30
const DAY = 24 * 60 * 60 * 1000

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

export function plainItems(items) {
  return items.map((item) => ({
    id: Math.random().toString(36).slice(2, 10),
    title: item.title,
    minutes: item.minutes || 0,
    owner: item.owner || null,
    notes: item.notes || ''
  }))
}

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

export function scheduleNext(roomId, seed) {
  const { people = [], ...rest } = seed
  const description = people.length > 0 ? t('With {names}', { names: list(people) }) : ''
  events.emit('schedule-meeting', {
    roomId,
    seed: { ...rest, agenda: plainItems(rest.agenda || []), description }
  })
}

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
