import * as events from './events.js'

let away = false
const listeners = new Set()

events.on('window-sight', (command) => {
  const next = command?.away === true
  if (next === away) return
  away = next
  for (const fn of [...listeners]) fn(away)
})

export function isAway() {
  return away
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function hidden() {
  return document.hidden || away
}
