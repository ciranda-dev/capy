import { secureOf } from '../chat/secure.js'
import { getMe } from '../../me.js'
import * as settings from '../../settings.js'
import * as status from '../../status.js'
import * as privacy from '../../privacy.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { ringtone } from '../../media/tones.js'
import { t } from '../../i18n.js'
import { fullOf, fullText, isHuddle } from './limit.js'

const RING_FOR = 30000
const FRESH = 60000
const EMPTY_FOR = 3000

let host = null
let actions = null
let ringing = null
const seen = new Map()

export function mountRing(handlers) {
  actions = handlers
  host = document.createElement('div')
  host.className = 'ring'
  host.hidden = true
  host.setAttribute('role', 'dialog')
  host.setAttribute('aria-labelledby', 'ring-title')
  host.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') stop()
  })
  document.body.append(host)
}

export function callChanged(roomId, people, { here, mine = [] }) {
  const now = Date.now()
  const others = people.filter((person) => !person.me)
  const elsewhere = !here && Array.isArray(mine) && mine.length > 0
  const known = seen.get(roomId)
  if (people.length === 0 && !here && !elsewhere) {
    if (known && known.emptySince === null) known.emptySince = now
  } else if (known && known.emptySince !== null && now - known.emptySince >= EMPTY_FOR) {
    seen.delete(roomId)
  } else if (known) {
    known.emptySince = null
  }
  const answered = elsewhere && ringing?.roomId === roomId && !ringing.quiet
  const lobby = actions?.lobby?.(roomId) === true
  if (ringing?.roomId === roomId) {
    if (ringing.quiet) {
      if (elsewhere) renderElsewhere(roomId, others)
      else stop()
    } else if (others.length === 0 || here || elsewhere || lobby) stop()
    else render(roomId, others)
  }
  if (lobby && !here && !elsewhere) {
    seen.set(roomId, { emptySince: null })
    return
  }
  if (here || elsewhere) {
    const first = !seen.has(roomId)
    seen.set(roomId, { emptySince: null })
    const show = (first && !quieted(roomId)) || answered
    const huddle = isHuddle(others) || isHuddle(mine)
    if (elsewhere && show && !ringing && !huddle) startElsewhere(roomId, others)
    return
  }
  if ((ringing && !ringing.quiet) || others.length === 0 || seen.has(roomId)) return
  seen.set(roomId, { emptySince: null })
  if (Math.max(...others.map((person) => person.ms)) > FRESH) return
  if (quieted(roomId)) return
  if (actions?.joinMode?.(roomId)?.mode === 'denied' || isHuddle(others)) return
  stop()
  start(roomId, others)
}

function quieted(roomId) {
  return (
    (settings.get('dnd') && !status.busy()) || (settings.get('mutedRooms') || []).includes(roomId)
  )
}

function startElsewhere(roomId, others) {
  ringing = { roomId, stop: () => {}, timer: setTimeout(stop, RING_FOR), quiet: true }
  renderElsewhere(roomId, others)
}

export function isRinging() {
  return !!ringing && !ringing.quiet
}

export function lobbyOpened(roomId) {
  if (ringing?.roomId === roomId && !ringing.quiet) stop()
  seen.set(roomId, { emptySince: null })
}

export function resetRing() {
  stop()
  seen.clear()
}

function start(roomId, others) {
  const silent = settings.get('sound') === false || status.busy()
  ringing = {
    roomId,
    stop: silent ? () => {} : ringtone(),
    timer: setTimeout(stop, RING_FOR)
  }
  render(roomId, others)
  if (!status.busy()) window.bridge.ringing?.(true)
  if (!document.hasFocus() && window.bridge.notify) {
    const caller = actions.who(roomId, callerOf(others).key)
    const secret = !!secureOf(roomId)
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
      silent: true,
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
  const asking = actions.joinMode?.(roomId)?.mode === 'ask'
  const yes = button('btn--join ring__btn--join', 'phone', asking ? t('Ask to join') : t('Join'))
  const full = fullOf(roomId, others)
  if (full) {
    yes.button.setAttribute('aria-disabled', 'true')
    yes.button.setAttribute('aria-label', fullText(full))
    yes.button.title = fullText(full)
    sub.textContent = actions.roomName(roomId) + ' · ' + fullText(full)
  }
  yes.button.addEventListener('click', () => {
    if (fullOf(roomId)) return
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
