import * as bus from './bus.js'
import * as settings from './settings.js'
import { getMe, onMe } from './me.js'

const HOUR = 60 * 60 * 1000
const STATUSES = ['active', 'away', 'busy', 'invisible']

const listeners = new Set()

let state = { status: 'active', until: 0, now: 'active' }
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
    now: known(message.now)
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
