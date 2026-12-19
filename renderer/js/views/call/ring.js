// Someone started a call in one of your rooms: a card at the top of the window says who
// is calling, with Join and Decline, and it rings (tones.js). Only a call that just started
// rings, once, for RING_FOR, and not with do-not-disturb on or the room muted; the room
// keeps showing the call and its Join button after that. A call you were in never rings
// again, and it only counts as over once it has been empty for EMPTY_FOR, so a connection
// that drops for a moment doesn't make it ring. With the window in the back, a system
// notification says so too, and the Dock bounces until it stops (electron/attention.js).
// A call that another device of yours is in is yours: it never rings here and no system
// notification says it. The same card comes up once, quietly (no sound, no ripple), saying your
// call is on another device, with Join to be in it from here too.
import { secureOf } from '../chat/secure.js'
import { getMe } from '../../me.js'
import * as settings from '../../settings.js'
import * as status from '../../status.js'
import * as privacy from '../../privacy.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { ringtone } from '../../media/tones.js'
import { t } from '../../i18n.js'
import { fullOf, fullText } from './limit.js'

const RING_FOR = 30000
const FRESH = 60000 // ms: a call older than this when you first see it doesn't ring
const EMPTY_FOR = 3000 // ms a call stays empty before the next one in the room is a new call

let host = null
// { join(roomId), who(roomId, key) → profile, roomName(roomId), lobby(roomId) (its lobby is open
// here), joinMode(roomId) (Ask to join: { mode: 'join' | 'ask' | 'denied' }) }
let actions = null
let ringing = null // { roomId, stop, timer, quiet }: quiet, the quiet card, which rings nothing
const seen = new Map() // room id -> { emptySince } for the call that already rang, or you were in

export function mountRing(handlers) {
  actions = handlers
  host = document.createElement('div')
  host.className = 'ring'
  host.hidden = true
  host.setAttribute('role', 'dialog')
  host.setAttribute('aria-labelledby', 'ring-title')
  host.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') stop() // declines
  })
  document.body.append(host)
}

// Each change in a room's call. here: you're in that call; mine: your other devices in it
// which are you
export function callChanged(roomId, people, { here, mine = [] }) {
  const now = Date.now()
  const others = people.filter((person) => !person.me)
  const elsewhere = !here && Array.isArray(mine) && mine.length > 0
  const known = seen.get(roomId)
  if (people.length === 0 && !here && !elsewhere) {
    if (known && known.emptySince === null) known.emptySince = now
  } else if (known && known.emptySince !== null && now - known.emptySince >= EMPTY_FOR) {
    seen.delete(roomId) // that call ended a while ago: this is a new one
  } else if (known) {
    known.emptySince = null // back before it counted as over: the same call
  }
  // it rang here and you answered on another device of yours: the card says where the call went
  const answered = elsewhere && ringing?.roomId === roomId && !ringing.quiet
  // Its lobby is open here (asking, waiting or denied): the lobby is that call, no card
  const lobby = actions?.lobby?.(roomId) === true
  if (ringing?.roomId === roomId) {
    if (ringing.quiet) {
      if (elsewhere) renderElsewhere(roomId, others)
      else stop()
    } else if (others.length === 0 || here || elsewhere || lobby) stop()
    else render(roomId, others)
  }
  if (lobby && !here && !elsewhere) {
    seen.set(roomId, { emptySince: null }) // a call whose lobby you opened doesn't ring after
    return
  }
  // You're in it, here or on another device of yours: it never rings for you
  if (here || elsewhere) {
    const first = !seen.has(roomId)
    seen.set(roomId, { emptySince: null })
    const show = (first && !quieted(roomId)) || answered
    if (elsewhere && show && !ringing) startElsewhere(roomId, others)
    return
  }
  if ((ringing && !ringing.quiet) || others.length === 0 || seen.has(roomId)) return
  seen.set(roomId, { emptySince: null }) // it rings once
  if (Math.max(...others.map((person) => person.ms)) > FRESH) return
  if (quieted(roomId)) return
  // In the minute after an owner or an admin didn't let you in, nothing rings for it
  if (actions?.joinMode?.(roomId)?.mode === 'denied') return
  stop() // a quiet card of another room's gives way
  start(roomId, others)
}

// Busy turns do-not-disturb on, but a call still rings, silently
function quieted(roomId) {
  return (
    (settings.get('dnd') && !status.busy()) || (settings.get('mutedRooms') || []).includes(roomId)
  )
}

// Your call is on another device. No ringtone and no system notification, ever: the
// card only says so, for as long as a call rings, and goes when you join or that device leaves
function startElsewhere(roomId, others) {
  ringing = { roomId, stop: () => {}, timer: setTimeout(stop, RING_FOR), quiet: true }
  renderElsewhere(roomId, others)
}

// A call rings now (the update that restarts by itself waits for it, js/auto-update.js); the
// quiet card rings nothing
export function isRinging() {
  return !!ringing && !ringing.quiet
}

// A room's lobby opened here: its ring stops, and that call rings no more (the lobby is it)
export function lobbyOpened(roomId) {
  if (ringing?.roomId === roomId && !ringing.quiet) stop()
  seen.set(roomId, { emptySince: null })
}

// Logged out: nothing rings for the rooms that were on screen
export function resetRing() {
  stop()
  seen.clear()
}

function start(roomId, others) {
  const silent = settings.get('sound') === false || status.busy() // busy rings silently
  ringing = {
    roomId,
    stop: silent ? () => {} : ringtone(),
    timer: setTimeout(stop, RING_FOR)
  }
  render(roomId, others)
  // With the window out of focus, main also bounces the Dock (or flashes the taskbar button)
  // until the ring stops, never under Do not disturb or Busy (electron/attention.js; main checks
  // Do not disturb too)
  if (!status.busy()) window.bridge.ringing?.(true)
  if (!document.hasFocus() && window.bridge.notify) {
    const caller = actions.who(roomId, callerOf(others).key)
    // A secure room's call says nothing of who or where
    const secret = !!secureOf(roomId)
    // With the privacy screen on, nobody and no room is named either
    const hidden = privacy.on()
    window.bridge.notify({
      roomId,
      title: secret
        ? 'Capy'
        : hidden
          ? t('Incoming call')
          : t('{name} is in a call', { name: caller.name || t('Someone') }),
      body: secret
        ? t('A call in a secure room')
        : hidden
          ? ''
          : t('{room} · call', { room: actions.roomName(roomId) }),
      silent: true, // it rings already
      // A secure room's notification says nothing, so on Windows and Linux a window hidden in the
      // tray comes up for its ring
      show: secret
    })
  }
}

function stop() {
  if (!ringing) return
  ringing.stop()
  clearTimeout(ringing.timer)
  if (!ringing.quiet) window.bridge.ringing?.(false)
  ringing = null
  host.hidden = true
  host.classList.remove('ring--quiet')
  host.replaceChildren()
}

// Whoever has been in the call longest: the one who started it if they are still in it, else the
// one there the longest, so the ring says they are in the call, never that they are calling
function callerOf(others) {
  return others.reduce((a, b) => (b.ms > a.ms ? b : a))
}

function render(roomId, others) {
  const caller = actions.who(roomId, callerOf(others).key)
  const face = document.createElement('span')
  face.className = 'ring__face'
  face.append(
    avatar({ key: caller.key, name: caller.name || caller.tag, look: caller.look ?? 0, size: 56 })
  )

  const title = document.createElement('p')
  title.className = 'ring__title'
  title.id = 'ring-title'
  const who = document.createElement('strong')
  who.textContent = caller.name || '#' + caller.tag
  // The name is its own element: the sentence goes round it, as the language puts it
  const [before, after] = t('{name} is in a call').split('{name}')
  title.append(before, who, after)

  const sub = document.createElement('p')
  sub.className = 'ring__sub'
  sub.textContent =
    actions.roomName(roomId) + ' · ' + t('{count} in call', { count: others.length })

  const text = document.createElement('div')
  text.className = 'ring__text'
  text.append(title, sub)

  const no = button('btn--hangup ring__btn--decline', 'phoneOff', t('Decline'))
  no.button.addEventListener('click', stop)
  // While the room's Ask to join holds you, the card's Join asks (it opens the lobby, which
  // asks), and says so
  const asking = actions.joinMode?.(roomId)?.mode === 'ask'
  const yes = button('btn--join ring__btn--join', 'phone', asking ? t('Ask to join') : t('Join'))
  // A full call's Join is off (recoloured by the standard, still focusable so its label is
  // read), and says why
  const full = fullOf(roomId, others)
  if (full) {
    yes.button.setAttribute('aria-disabled', 'true')
    yes.button.setAttribute('aria-label', fullText(full))
    yes.button.title = fullText(full)
    sub.textContent = actions.roomName(roomId) + ' · ' + fullText(full)
  }
  yes.button.addEventListener('click', () => {
    if (fullOf(roomId)) return // the sub line says why
    stop()
    actions.join(roomId)
  })
  const buttons = document.createElement('div')
  buttons.className = 'ring__buttons'
  buttons.append(no.element, yes.element)

  host.classList.remove('ring--quiet')
  host.replaceChildren(face, text, buttons)
  host.hidden = false
}

// The quiet card. Your face, "Your call is on another device", the room and how many are
// in the call (you once), Not now and Join. The card's size is the ring's: nothing moves
function renderElsewhere(roomId, others) {
  const me = getMe() || {}
  const face = document.createElement('span')
  face.className = 'ring__face'
  face.append(avatar({ key: me.key, name: me.name || me.tag, look: me.look ?? 0, size: 56 }))

  const title = document.createElement('p')
  title.className = 'ring__title'
  title.id = 'ring-title'
  title.textContent = t('Your call is on another device')

  const sub = document.createElement('p')
  sub.className = 'ring__sub'
  sub.textContent =
    actions.roomName(roomId) + ' · ' + t('{count} in call', { count: others.length + 1 })

  const text = document.createElement('div')
  text.className = 'ring__text'
  text.append(title, sub)

  const no = button('ring__btn--dismiss', 'x', t('Not now'))
  no.button.addEventListener('click', stop)
  const yes = button('btn--join ring__btn--join', 'phone', t('Join'))
  yes.button.addEventListener('click', () => {
    stop()
    actions.join(roomId)
  })
  const buttons = document.createElement('div')
  buttons.className = 'ring__buttons'
  buttons.append(no.element, yes.element)

  host.classList.add('ring--quiet')
  host.replaceChildren(face, text, buttons)
  host.hidden = false
}

// One of the card's answers: a round lg button of the standard (join, hangup, or the
// secondary for Not now) with its word under it. The word is the button's name already
// (aria-label), so it is hidden from screen readers, and a click on it is a click on the button
function button(className, name, label) {
  const element = document.createElement('span')
  element.className = 'ring__btn'
  const circle = document.createElement('button')
  circle.type = 'button'
  circle.className = 'btn btn--icon btn--round btn--lg ' + className
  circle.setAttribute('aria-label', label)
  circle.append(icon(name))
  const text = document.createElement('span')
  text.className = 'ring__btn-label'
  text.setAttribute('aria-hidden', 'true')
  text.textContent = label
  text.addEventListener('click', () => circle.click())
  element.append(circle, text)
  return { element, button: circle }
}
