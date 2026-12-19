import { icon } from '../../ui/icons.js'
import { h } from './dom.js'
import { t } from '../../i18n.js'
import * as events from '../../events.js'

const bridge = window.bridge
const secureRooms = new Map()
const shown = { chat: null, lobby: null, call: null }
let protecting = false
const shields = new Set()
let asked = false
let askedRoom = false

export const PROTECTS_SCREEN = bridge.platform !== 'linux'

export function setSecureRooms(list) {
  secureRooms.clear()
  for (const room of list) if (room.secure) secureRooms.set(room.id, room.secure)
  sync()
}

export function forgetSecure(id) {
  secureRooms.delete(id)
  for (const place of Object.keys(shown)) if (shown[place] === id) shown[place] = null
  sync()
}

export function secureOf(id) {
  return secureRooms.get(id) || null
}

export function secureLabel(secure) {
  return t('Secure · ephemeral · {count} max', { count: secure.capacity })
}

export function someoneElseOnline(people) {
  for (const person of people || []) if (person?.online && !person.me && !person.left) return true
  return false
}

export const START_ALONE = 'Start the call when someone else is here'
export function startAloneNote() {
  return t('Start the call when someone else is here')
}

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

// rounded up, so it never says 0 min before the room goes
function timeLeft(ms) {
  if (ms < 60000) return t('under a minute')
  const minutes = Math.ceil(ms / 60000)
  if (minutes < 60) return t('{count} min', { count: minutes })
  const hours = Math.floor(minutes / 60)
  if (minutes % 60 === 0) return t('{count} h', { count: hours })
  return t('{hours} h {minutes} min', { hours, minutes: minutes % 60 })
}

export function eraseRule() {
  return t('This room is erased when its call ends, or 24 hours after it was made.')
}

const CLOCK_MS = 10 * 1000
setInterval(() => {
  if (secureRooms.size > 0) events.emit('secure-clock')
}, CLOCK_MS)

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

export function setShown(place, roomId) {
  const before = shown[place]
  shown[place] = roomId ?? null
  sync()
  if (before !== shown[place]) events.emit('shown', { place, roomId: shown[place] })
}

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

export function shield(reason, on) {
  if (on) shields.add(reason)
  else shields.delete(reason)
  ask()
}

function ask() {
  const want = protecting || shields.size > 0
  if (want === asked && protecting === askedRoom) return
  asked = want
  askedRoom = protecting
  bridge.setSecure?.(want, protecting)
}

for (const type of ['copy', 'cut', 'contextmenu', 'dragstart']) {
  document.addEventListener(
    type,
    (event) => {
      if (protecting) event.preventDefault()
    },
    true
  )
}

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
