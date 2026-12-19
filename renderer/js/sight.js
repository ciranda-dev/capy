// Whether Capy's window is out of sight: minimized or hidden away, as main says ('app:command' {
// type: 'window-sight', away }, electron/throttle.js). While a call is on, main turns Chromium's
// background throttling off so the call goes on at pace in a window nobody sees, and the page then
// says it is visible however its window is: document.hidden alone no longer tells. The privacy
// screen that turns on in the background reads this too, and so does the call's diagnostics line.
// Nothing of it is sent anywhere
import * as events from './events.js'

let away = false
const listeners = new Set()

events.on('window-sight', (command) => {
  const next = command?.away === true
  if (next === away) return
  away = next
  for (const fn of [...listeners]) fn(away)
})

// Minimized or hidden away now (false until main says otherwise)
export function isAway() {
  return away
}

// fn(away) each time it changes; returns a function that stops it
export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Out of sight by the page's own word or its window's: what "in the background" means here
export function hidden() {
  return document.hidden || away
}
