import * as bus from './bus.js'
import * as settings from './settings.js'
import { getMe, onMe } from './me.js'
import { t, clockLocale } from './i18n.js'

const HOUR = 60 * 60 * 1000
const LEADING_EMOJI =
  /^(\p{Extended_Pictographic}(?:\u{FE0F}|\p{Emoji_Modifier}|\u{200D}\p{Extended_Pictographic}\u{FE0F}?)*)\s*/u

export const MEETING = '📅'
const STATUSES = ['active', 'away', 'busy', 'invisible']

const listeners = new Set()

let state = { status: 'active', until: 0, now: 'active', meeting: false }
let heard = false

export function current() {
  return { ...state }
}

export function busy() {
  return state.now === 'busy'
}

export function invisible() {
  return state.now === 'invisible'
}

export function pick(status, until = 0) {
  bus.send('set-status', { status, until })
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function tell() {
  for (const fn of listeners) fn(current())
}

function known(status) {
  return STATUSES.includes(status) ? status : 'active'
}

bus.on('status', (message) => {
  const wasBusy = busy()
  state = {
    status: known(message.status),
    until: Number(message.until) || 0,
    now: known(message.now),
    meeting: message.meeting === true
  }
  heard = true
  if (busy() && !wasBusy) {
    if (settings.get('dndBeforeBusy') === null) settings.set('dndBeforeBusy', !!settings.get('dnd'))
    settings.set('dnd', true)
  } else if (!busy() && settings.get('dndBeforeBusy') !== null) {
    settings.set('dnd', settings.get('dndBeforeBusy') === true)
    settings.set('dndBeforeBusy', null)
  }
  carryOver()
  tell()
})

let asked = false
function carryOver() {
  if (settings.get('online') !== false || !heard || !getMe()) return
  if (state.status === 'invisible') {
    settings.set('online', true)
    return
  }
  if (asked) return
  asked = true
  pick('invisible', 0)
}
onMe(() => {
  if (!getMe()) heard = asked = false
  carryOver()
})

export function forAnHour() {
  return Date.now() + HOUR
}

export function untilTomorrow() {
  const now = new Date()
  const tomorrow = new Date(now)
  tomorrow.setDate(now.getDate() + 1)
  tomorrow.setHours(9, 0, 0, 0)
  return tomorrow.getTime()
}

export function clearsAt(kind, now = new Date()) {
  if (kind === '30m') return now.getTime() + HOUR / 2
  if (kind === '1h') return now.getTime() + HOUR
  const end = new Date(now)
  if (kind === 'week') end.setDate(end.getDate() + ((7 - end.getDay()) % 7))
  if (kind !== 'today' && kind !== 'week') return 0
  end.setHours(23, 59, 59, 999)
  return end.getTime()
}

export function splitStatus(status) {
  const text = typeof status === 'string' ? status : ''
  const found = LEADING_EMOJI.exec(text)
  return found ? { emoji: found[1], text: text.slice(found[0].length) } : { emoji: '', text }
}

export function untilLabel(clears) {
  const at = new Date(clears)
  const time = { hour: '2-digit', minute: '2-digit' }
  const when =
    at.toDateString() === new Date().toDateString()
      ? at.toLocaleTimeString(clockLocale, time)
      : at.toLocaleString(clockLocale, {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          ...time
        })
  return t('Until {time}', { time: when })
}

export function shownStatus(person) {
  const over = person.clears > 0 && person.clears <= Date.now()
  if (typeof person.status === 'string' && person.status && !over) {
    return person.status.slice(0, 200)
  }
  return person.meeting === true ? MEETING + ' ' + t('In a meeting') : ''
}
