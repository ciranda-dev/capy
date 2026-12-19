// What the notes pane knows of each room, and what its tabs draw with
import { getMe, tagOf } from '../../me.js'
import { t, lang, clockLocale, capital } from '../../i18n.js'
import { lengthOf } from '../../ui/duration.js'
import { minutesShown } from '../call/after-plan.js'
import { sourceOf } from '../call/approve.js'

export const members = new Map() // room id -> [{ key, tag, name, look, me }]

export const rooms = new Map() // room id -> { name }

export const tasks = new Map() // room id -> the room's tasks, as the worker pushes them

export function who(roomId, key) {
  const me = getMe()
  if (me && key === me.key) return { ...me, me: true }
  const member = (members.get(roomId) || []).find((person) => person.key === key)
  return member || { key, tag: tagOf(key), name: null, look: 0 }
}

export function nameOf(roomId, key) {
  const person = who(roomId, key)
  return person.name || '#' + person.tag
}

// Who a task is for, by name: a member (you too), or the name as said in the call
export function ownerName(roomId, owner) {
  if (typeof owner !== 'string' || owner === '') return ''
  const me = getMe()
  const known =
    (me && owner === me.key) || (members.get(roomId) || []).some((person) => person.key === owner)
  return known ? nameOf(roomId, owner) : owner
}

export function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

// { long: true }: the day in full, with its year and never "Today" (a saved file)
export function whenOf(notes, { long = false } = {}) {
  const start = new Date(notes.startedAt)
  const day =
    !long && start.toDateString() === new Date().toDateString()
      ? t('Today')
      : capital(
          start.toLocaleDateString(lang, {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            ...(long && { year: 'numeric' })
          })
        )
  const time = start.toLocaleTimeString(clockLocale, { hour: '2-digit', minute: '2-digit' })
  const length = notes.endedAt
    ? ' · ' + lengthOf(notes.endedAt - notes.startedAt)
    : ' · ' + t('still going')
  return (
    day +
    ', ' +
    time +
    length +
    ' · ' +
    (notes.people.length === 1
      ? t('1 person')
      : t('{count} people', { count: notes.people.length }))
  )
}

// Yours first, else the room's; the room's when the two differ and the switch says so
export function shownMinutes(open, notes) {
  const shared = notes?.minutes || null
  if (open?.source === 'room' && shared && sourceOf(shared, open.mine, 'room').roomShown) {
    return shared
  }
  return minutesShown(open?.mine, shared, getMe()?.key)?.minutes || null
}

export function sourceNow(open, notes) {
  return sourceOf(notes?.minutes || null, open?.mine, open?.source)
}

// notes: null while they're being read
export function titleOf(open, notes, roomId) {
  const room = rooms.get(roomId)
  return (
    shownMinutes(open, notes)?.title ||
    notes?.meeting?.title ||
    (room?.name ? t('Call in {room}', { room: room.name }) : t('Call in the room'))
  )
}
