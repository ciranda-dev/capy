// A tile on the stage: a person, a shared screen or a presented PDF
import { tagOf } from '../../me.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import * as backdrop from '../../media/backdrop.js'
import { statusChip } from '../../ui/backdrop.js'
import { signal } from './quality.js'
import { breakoutOf, groupBadge } from './breakout.js'
import { guestOf } from './shelf.js'
import { report, safely } from '../../safe.js'
import { t } from '../../i18n.js'
import { el, TILE_BUTTON, roomId, ordinal, render, deck } from '../call.js'
import { selfView, videoPlayer, camera, screenView, screenPlayer, stopScreen } from './camera.js'
import { ownerMenu } from './controls.js'
import { togglePin, pinned, shelf, minimize } from './guests.js'
import { mic } from './mic.js'
import { waiting, rangOut, hands, runsFor } from './people.js'
import { setShape } from './stage.js'
import { sharedCorner } from './zoom-tools.js'

export let meTile = null // your tile, where the level shows
export const drawnCameras = new Set() // identity keys of the people whose tile it drew, as it draws

export function startTiles() {
  meTile = null
  drawnCameras.clear()
}

function pinButton(id, label, isPinned) {
  const pin = el('button', TILE_BUTTON + ' call__pin')
  pin.type = 'button'
  pin.setAttribute('aria-pressed', String(isPinned))
  pin.setAttribute(
    'aria-label',
    isPinned ? t('Unpin {name}', { name: label }) : t('Pin {name}', { name: label })
  )
  pin.title = isPinned ? t('Unpin') : t('Pin')
  pin.append(icon('pin'))
  pin.addEventListener('click', () => togglePin(id))
  return pin
}

// size: 'grid', 'main' (pinned) or 'strip' (beside the pinned one)
export function tile(item, size) {
  try {
    return buildTile(item, size)
  } catch (err) {
    // one tile that can't be drawn is an empty card; everyone else's is still there
    report(err)
    const card = el('div', 'call__tile call__tile--' + size)
    card.dataset.tile = item.id
    return card
  }
}

function buildTile(item, size) {
  if (item.kind === 'screen') return screenTile(item, size)
  if (item.kind === 'deck') return deckTile(item, size)
  const { id, person } = item
  const isPinned = pinned === id
  const card = el('div', 'call__tile call__tile--' + size + (isPinned ? ' is-pinned' : ''))
  card.dataset.tile = id
  if (person.speaking) card.classList.add('is-speaking')
  const label = person.device
    ? t('You (other device)')
    : person.name || '#' + (person.tag || tagOf(person.key))
  const face = avatar({
    key: person.key,
    name: person.name || tagOf(person.key),
    look: person.look ?? 0,
    size: size === 'strip' ? 64 : size === 'main' ? 168 : 132,
    zoom: true
  })
  // the words in a span of their own, so the privacy screen never hides the crossed-out mic
  const name = el('span', 'call__name')
  name.append(el('span', 'call__name-text', person.me ? t('{name} (you)', { name: label }) : label))
  if (person.me) {
    card.classList.add('is-me')
    if (waiting && !rangOut) card.classList.add('is-calling')
    meTile = card
    if (!mic || mic.muted) {
      const off = icon('micOff', mic ? t('Muted') : t('Microphone off'))
      off.classList.add('call__muted')
      name.append(off)
    }
  }
  const meta = el('span', 'call__meta mono', '#' + (person.tag || tagOf(person.key)))

  const pin = pinButton(id, label, isPinned)
  card.addEventListener('dblclick', () => togglePin(id))

  card.append(face, name, meta, pin)
  const mark = person.device ? null : signal(person.quality, { me: person.me })
  if (mark) card.append(mark)
  if (breakoutOf(roomId) && Number.isInteger(person.group)) {
    card.append(groupBadge(person.group))
    card.classList.add('has-group')
  }
  const raised = !person.device && hands().find((hand) => hand.key === person.key)
  if (raised) {
    const badge = el('span', 'call__hand')
    badge.setAttribute(
      'aria-label',
      t('Hand raised, {place} in line', { place: ordinal(raised.n) })
    )
    badge.title = t('Hand raised')
    badge.append(icon('hand'), el('span', 'call__hand-n', String(raised.n)))
    card.append(badge)
    card.classList.add('has-hand')
  }
  if (!person.me && !person.device && runsFor(person.key)) {
    const more = el('button', TILE_BUTTON + ' call__pin call__more')
    more.type = 'button'
    more.setAttribute('aria-label', t('More for {name}', { name: label }))
    more.setAttribute('aria-haspopup', 'menu')
    more.title = t('More')
    more.append(icon('more'))
    more.addEventListener('click', (event) => {
      event.stopPropagation()
      ownerMenu(more, person, label)
    })
    card.append(more)
  }
  // an older Capy seats the call without you: you don't hear each other
  if (person.unheard && !person.me && !person.device) {
    const apart = el('span', 'call__apart', t('Older Capy'))
    const why = t(
      '{name} is on an older Capy, which holds 16 people in a call: you don’t hear each other. Updating Capy fixes it.',
      { name: label }
    )
    apart.title = why
    apart.setAttribute('aria-label', why)
    card.append(apart)
    card.classList.add('is-apart')
  }
  // a tile drawn is a camera the window takes
  if (!person.me) drawnCameras.add(person.key)
  const picture = person.me ? selfView : person.video ? videoPlayer?.canvasFor(person.key) : null
  if (picture) {
    card.classList.add('has-video')
    card.prepend(picture)
  }
  if (person.me && camera) {
    const chip = statusChip(backdrop.statusOf(camera))
    if (chip) card.append(chip)
  }
  return card
}

function screenTile({ id, person }, size) {
  const isPinned = pinned === id
  const card = el(
    'div',
    'call__tile call__tile--screen call__tile--' + size + (isPinned ? ' is-pinned' : '')
  )
  card.dataset.tile = id
  if (size === 'main') setShape(card, id)
  const label = person.me
    ? t('You’re presenting')
    : t('{name}’s screen', { name: person.name || '#' + (person.tag || tagOf(person.key)) })
  const picture = person.me ? screenView : screenPlayer?.canvasFor(person.key)
  if (picture) {
    if (size !== 'main') picture.style.transform = '' // a zoom shows on the main place only
    card.append(picture)
  }
  const name = el('span', 'call__name call__name--screen')
  name.append(icon('screenShare'), el('span', 'call__name-text', label))
  card.append(name)
  if (person.me && size !== 'strip') {
    const stop = el('button', 'btn btn--hangup call__stop-share')
    stop.type = 'button'
    stop.append(icon('x'), document.createTextNode(t('Stop presenting')))
    stop.addEventListener('click', () => {
      stopScreen()
      render()
    })
    card.append(stop)
  }
  const pin = pinButton(id, label, isPinned)
  // on the main place a double click zooms; elsewhere it pins, as on every tile
  if (size !== 'main') card.addEventListener('dblclick', () => togglePin(id))
  card.append(pin)
  if (!person.me) addMinimize(card, id) // yours has Stop presenting
  sharedCorner(card, id, size)
  return card
}

// The deck's own element, which keeps the picture across redraws
function deckTile({ id }, size) {
  const isPinned = pinned === id
  const card = el(
    'div',
    'call__tile call__tile--screen call__tile--deck call__tile--' +
      size +
      (isPinned ? ' is-pinned' : '')
  )
  card.dataset.tile = id
  const body = deck.element(size)
  const hadFocus = body.contains(document.activeElement)
  // a zoom shows on the main place only
  if (size !== 'main') {
    const page = body.querySelector('.deck__page')
    if (page) page.style.transform = ''
  }
  card.append(body)
  if (hadFocus) body.focus()
  const label = t('Presentation')
  const pin = pinButton(id, label, isPinned)
  card.append(pin)
  if (!deck.view?.mine) addMinimize(card, id)
  sharedCorner(card, id, size)
  return card
}

// On a tile someone else put on your stage
function addMinimize(card, id) {
  if (!guestOf(shelf, id)) return
  const button = el('button', TILE_BUTTON + ' call__min')
  button.type = 'button'
  button.setAttribute('aria-label', t('Minimize to the header'))
  button.title = t('Minimize to the header') + ' · Esc'
  button.append(icon('minimize'))
  button.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      minimize(id)
    })
  )
  button.addEventListener('dblclick', (event) => event.stopPropagation())
  card.dataset.guest = id
  card.classList.add('has-min')
  card.append(button)
}
