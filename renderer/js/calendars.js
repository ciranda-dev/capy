// The calendars imported on this device (capy-worker's calendars.js): their names and how many events
// each holds, never the times. Asked for once rooms are here, and again by Settings
import * as bus from './bus.js'
import { onMe } from './me.js'
import { listOf } from './safe.js'

let state = { locked: false, calendars: [] }
let asked = false
let mounted = false
const listeners = new Set()

export function mountCalendars() {
  if (mounted) return
  mounted = true
  bus.on('calendars', ({ locked, calendars }) => {
    changed({ locked: locked === true, calendars: listOf(calendars).filter(isCalendar) })
  })
  bus.on('rooms', () => {
    if (asked) return
    asked = true
    askCalendars()
  })
  onMe((me) => {
    if (me !== false) return
    asked = false
    changed({ locked: false, calendars: [] })
  })
}

function changed(next) {
  state = next
  for (const fn of [...listeners]) fn(state)
}

export function askCalendars() {
  bus.send('get-calendars', {})
}

export function calendarsNow() {
  return state
}

export function onCalendars(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function isCalendar(item) {
  return (
    typeof item?.id === 'string' &&
    typeof item.name === 'string' &&
    Number.isFinite(item.at) &&
    Number.isInteger(item.events) &&
    Number.isInteger(item.partial)
  )
}
