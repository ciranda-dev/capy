// Secure rooms in the window. While one is on screen (its messages, its lobby or its call) every
// Capy window is kept out of screenshots, recordings and screen shares (Electron's content
// protection, which macOS and Windows honour and Linux doesn't), DevTools stay closed, and
// nothing in the window can be copied, cut, dragged out or right-clicked. The worker keeps it
// out of everything else: no files, no recordings, no transcript, no AI.
import { icon } from '../../ui/icons.js'
import { h } from './dom.js'
import { t } from '../../i18n.js'
import * as events from '../../events.js'

const bridge = window.bridge
const secureRooms = new Map() // room id -> its { capacity, eraseAt }
const shown = { chat: null, lobby: null, call: null } // the room each place shows
let protecting = false
// Other screens kept out of screenshots and recordings the same way, by reason: the 24 words
// while Settings → Recovery words shows them or asks three of them. They ask main for the
// protection only; the rest (no copy, no right-click) stays a secure room's
const shields = new Set()
let asked = false // what main was last asked for
let askedRoom = false // and whether a secure room was one of the reasons

export const PROTECTS_SCREEN = bridge.platform !== 'linux'

export function setSecureRooms(list) {
  secureRooms.clear()
  for (const room of list) if (room.secure) secureRooms.set(room.id, room.secure)
  sync()
}

// An erased room: off every place that showed it, and protection with it
export function forgetSecure(id) {
  secureRooms.delete(id)
  for (const place of Object.keys(shown)) if (shown[place] === id) shown[place] = null
  sync()
}

export function secureOf(id) {
  return secureRooms.get(id) || null
}

// "Secure · ephemeral · 2 max", what the room's header and its call say
export function secureLabel(secure) {
  return t('Secure · ephemeral · {count} max', { count: secure.capacity })
}

// A secure room is erased when its call ends, so its call isn't started alone: someone else of
// the room has to be online, as the room's header shows it. `people`: the room's members
// ({ online, me, left }). Joining a call already running is always allowed
export function someoneElseOnline(people) {
  for (const person of people || []) if (person?.online && !person.me && !person.left) return true
  return false
}

// What the worker answers to a start with nobody else there (account.js), and what the view says
export const START_ALONE = 'Start the call when someone else is here'
export function startAloneNote() {
  return t('Start the call when someone else is here')
}

// When a secure room is erased, as the room says it: the room goes when its call ends, else
// when its day runs out (`eraseAt`, the worker's own clock of it: 24 hours from when it was made,
// account.js erases it then, call or not), or when its owner erases it. The room says so: { text,
// title, soon, at }, `soon` in its last hour, when it counts down by the minute; while its call
// is on it goes with the call, and says by when at the latest. `text` is '' when the worker gave
// no time; `time` is what is left, in words ("42 min")
const HOUR = 60 * 60 * 1000
export function eraseClock(secure, inCall = false, now = Date.now()) {
  const at = Number(secure?.eraseAt)
  if (!Number.isFinite(at) || at <= 0) {
    const text = inCall ? t('Erases when the call ends') : ''
    return { text, title: text, soon: false, at: null }
  }
  const left = at - now
  const soon = left < HOUR
  const time = timeLeft(left)
  if (inCall) {
    const latest = t('Erases when the call ends, or in {time} at the latest', { time })
    return { text: soon ? latest : t('Erases when the call ends'), title: latest, soon, at, time }
  }
  const text = left <= 0 ? t('Erasing now…') : t('Erases in {time}', { time })
  return { text, title: text, soon, at, time }
}

// What is left, rounded up to the minute, so it never says 0 min before the room goes
function timeLeft(ms) {
  if (ms < 60000) return t('under a minute')
  const minutes = Math.ceil(ms / 60000)
  if (minutes < 60) return t('{count} min', { count: minutes })
  const hours = Math.floor(minutes / 60)
  if (minutes % 60 === 0) return t('{count} h', { count: hours })
  return t('{hours} h {minutes} min', { hours, minutes: minutes % 60 })
}

// The rules in one sentence, for the room's welcome, its invite and the Join dialog
export function eraseRule() {
  return t('This room is erased when its call ends, or 24 hours after it was made.')
}

// Every few seconds while there's a secure room, the places that show its clock write it again
// (only what changed): the header, the room list and the line under the composer
const CLOCK_MS = 10 * 1000
setInterval(() => {
  if (secureRooms.size > 0) events.emit('secure-clock')
}, CLOCK_MS)

// A small shield with the label, for headers
export function secureBadge(secure) {
  return h(
    'span',
    { class: 'secure-badge', title: protectionNote() },
    icon('shield'),
    secureLabel(secure)
  )
}

export function protectionNote() {
  return PROTECTS_SCREEN
    ? t(
        'Capy asks the system to keep it out of screenshots and recordings while this room is open; an app that ignores the request can still capture it'
      )
    : t('This system can’t keep Capy out of screenshots: Linux has no way to ask for it')
}

// place: 'chat', 'lobby' or 'call'; roomId: the room it shows, or null
export function setShown(place, roomId) {
  const before = shown[place]
  shown[place] = roomId ?? null
  sync()
  // what reads what is on screen hears it changed (call/read-ahead.js)
  if (before !== shown[place]) events.emit('shown', { place, roomId: shown[place] })
}

// The room a place shows now, or null
export function shownOf(place) {
  return shown[place] ?? null
}

export function isProtecting() {
  return protecting
}

function sync() {
  const on = Object.values(shown).some((id) => id !== null && secureRooms.has(id))
  document.documentElement.classList.toggle('is-secure', on)
  if (on === protecting) return
  protecting = on
  ask()
  events.emit('secure-state', on)
}

// A screen other than a secure room's out of screenshots (on) or not any more
export function shield(reason, on) {
  if (on) shields.add(reason)
  else shields.delete(reason)
  ask()
}

// Main keeps the windows out of screenshots for either reason, and, for a secure room alone,
// lets nothing out: the recovery words' own screen still copies them (Copy words)
function ask() {
  const want = protecting || shields.size > 0
  if (want === asked && protecting === askedRoom) return
  asked = want
  askedRoom = protecting
  bridge.setSecure?.(want, protecting)
}

// Nothing leaves a secure room by the clipboard or a drag, and there's no context menu
for (const type of ['copy', 'cut', 'contextmenu', 'dragstart']) {
  document.addEventListener(
    type,
    (event) => {
      if (protecting) event.preventDefault()
    },
    true
  )
}

// Why a secure room went away, for the pane that showed it. This device knows only what it did:
// the others throw their keys away as they hear it, or as their own day runs out
export function erasedReason(reason) {
  switch (reason) {
    case 'ended':
      return t('Its call ended, so this device threw away its keys. The others do as they hear it.')
    case 'timer':
      return t(
        'Its day ran out, so this device threw away its keys. The others do when theirs runs out.'
      )
    case 'owner':
      return t(
        'Its owner erased it, so this device threw away its keys. The others do as they hear it.'
      )
    default:
      return t('You erased it from this device. Its keys are gone.')
  }
}
