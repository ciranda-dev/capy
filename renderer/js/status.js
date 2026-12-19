// Your status: Active, Away, Busy or Invisible, picked from your avatar in the sidebar or from the menu bar, and
// nothing else. Capy never makes you Away by itself: an idle computer, a locked screen or a sleep are nobody's
// business. The worker keeps the pick (in the account, so every device follows it) and says it in the presence
// hello; this module asks for a pick and hears what is on. Invisible hides your online status for as long as it
// lasts: the worker says no hello that names you, so people in your rooms see you as not connected (no typing, no
// Seen) while your messages still go, and a call you join shows you to its room. Settings → Privacy's Online
// status switch is its lasting form (off is Invisible until you change it)
import * as bus from './bus.js'
import * as settings from './settings.js'
import { getMe, onMe } from './me.js'

const HOUR = 60 * 60 * 1000
const STATUSES = ['active', 'away', 'busy', 'invisible']

const listeners = new Set()

let state = { status: 'active', until: 0, now: 'active' } // the pick on, what the device says
let heard = false // the worker said the status since the account opened

// The status as it is now: { status (the pick that is on), until, now (what this device says) }
export function current() {
  return { ...state }
}

// Whether this device says Busy: then Do not disturb is on and calls ring silently
export function busy() {
  return state.now === 'busy'
}

// Whether you are Invisible now: the people in your rooms see you as not connected
export function invisible() {
  return state.now === 'invisible'
}

// The pick: Active, or an Away, Busy or Invisible that stays until you change it or it ends
export function pick(status, until = 0) {
  bus.send('set-status', { status, until })
}

// Called when the status changes, with the new one
export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function tell() {
  for (const fn of listeners) fn(current())
}

// Only the four words: anything else (an older app's 'auto' among them) is Active
function known(status) {
  return STATUSES.includes(status) ? status : 'active'
}

// The worker says what the status is, and what this device says now
bus.on('status', (message) => {
  const wasBusy = busy()
  state = {
    status: known(message.status),
    until: Number(message.until) || 0,
    now: known(message.now)
  }
  heard = true
  // Busy turns Do not disturb on: the calls still ring, but silently. It goes back to
  // what it was when Busy ends, and what it was is kept across a restart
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

// The old `online` switch (which the worker still obeys) is now Invisible's lasting form, kept by the account: a
// device that had it off takes Invisible once its account is open, and the old switch goes back on only once the
// worker says Invisible is on, so nothing shows you in between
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
  if (!getMe()) heard = asked = false // logged out: the next account says its own status
  carryOver()
})

// "For 1 hour", and "until tomorrow" (at nine in the morning)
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
