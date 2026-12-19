// The header's chips: each folded guest, each thing someone shares, the canvas someone leads and
// your raised hand
import { tagOf } from '../../me.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { showMenu } from '../chat/popups.js'
import { foldedGuests } from './shelf.js'
import { secureOf } from '../chat/secure.js'
import { attempt, safely } from '../../safe.js'
import { t } from '../../i18n.js'
import { asksChip } from './asks.js'
import { roomId, root, el, ordinal } from '../call.js'
import { canvasOpen, canvas, toggleCanvas } from './canvas-notes.js'
import { setHand } from './controls.js'
import { stageItems, shelf, guestList, canvasLeader, showOnStage, seen, setKeep } from './guests.js'
import { lobby } from './join.js'
import { hostIn, nameOf, calls, hands, who } from './people.js'
import { showTab, panelTab } from './side-panel.js'
import { layout } from './stage.js'
import { putOnStage, stageView, endFullScreen } from './zoom-tools.js'

// who else is on the canvas now: key -> when their cursor last moved on it or they drew
export const onCanvas = new Map()
const CANVAS_QUIET = 60000 // ms without a move or an edit before someone is no longer said to be on it
export let canvasSaid = '' // the chips' canvas part as last drawn

const SHORTCUT = window.bridge?.platform === 'darwin' ? '⌘⇧M' : 'Ctrl+Shift+M'
const TITLE_MIN = 120 // px the call's name keeps before a chip gives up its words

let refocusing = false
export const headerWatch = new window.ResizeObserver(() => attempt(fitShelf))

// The canvas someone leads is an invitation: it never opens by itself
export function shelfView() {
  if (!roomId) return null
  const held = new Set(
    [...root.querySelectorAll('.call__header .shelf-chip.is-new')].map((chip) => chip.dataset.guest)
  )
  const here = new Set(stageItems().map((item) => item.id))
  const chips = []
  // who waits to join, for the owner and the admins
  const asking = hostIn(roomId) ? attempt(() => asksChip(roomId, { onShow: showAsks }), null) : null
  if (asking) chips.push(asking)
  // your own raised hand first, where you look
  const hand = attempt(handChip, null)
  if (hand) chips.push(hand)
  // each thing someone else shares, in the order it began; one you folded has its own, with Show
  const folded = new Map(foldedGuests(shelf).map((guest) => [guest.id, guest]))
  for (const share of guestList()) {
    const guest = folded.get(share.id)
    if (guest) {
      if (here.has(guest.id)) chips.push(attempt(() => guestChip(guest, held.has(guest.id)), null))
      folded.delete(share.id)
    } else if (here.has(share.id)) chips.push(attempt(() => shareChip(share), null))
  }
  for (const guest of folded.values()) {
    if (here.has(guest.id)) chips.push(attempt(() => guestChip(guest, held.has(guest.id)), null))
  }
  // the canvas: an invitation while someone leads it and it is closed here, else who is on it
  const leader = canvasOpen ? null : canvasLeader()
  if (leader) chips.push(attempt(() => canvasChip(leader), null))
  else chips.push(attempt(canvasShareChip, null))
  canvasSaid = canvasSign()
  const shown = chips.filter(Boolean)
  if (shown.length === 0) return null
  const box = el('div', 'shelf')
  box.append(...shown)
  return box
}

// Lit while it is on your stage; a click puts it there, and nothing new takes its place
function shareChip(share) {
  const name = nameOf(share.by)
  const words = share.kind === 'deck' ? t('PDF · {name}', { name }) : t('Screen · {name}', { name })
  const on = layout.main === share.id || layout.beside === share.id
  const chip = el('button', 'chip chip--btn shelf-share')
  chip.type = 'button'
  chip.dataset.guest = share.id
  chip.dataset.part = 'share'
  chip.setAttribute('aria-pressed', String(on))
  chip.title = on ? t('On your stage') : t('Show it on your stage')
  chip.setAttribute('aria-label', words + ', ' + chip.title)
  chip.append(
    icon(share.kind === 'deck' ? 'document' : 'screenShare'),
    el('span', 'shelf-share__words', words)
  )
  chip.addEventListener(
    'click',
    safely(() => putOnStage(share.id))
  )
  return chip
}

function canvasPeople() {
  if (!canvas || !roomId || secureOf(roomId)) return []
  const now = Date.now()
  const here = new Set((calls.get(roomId) || []).filter((p) => !p.me).map((p) => p.key))
  return [...onCanvas]
    .filter(([key, at]) => here.has(key) && now - at < CANVAS_QUIET)
    .map(([key]) => key)
}

// What the canvas's chip says now, to draw it again only when that changes
export function canvasSign() {
  return canvasPeople().join(',') + (canvasOpen ? ':open' : '')
}

function canvasShareChip() {
  const keys = canvasPeople()
  if (keys.length === 0) return null
  const name = nameOf(keys[0])
  const words =
    keys.length === 1
      ? t('Canvas · {name}', { name })
      : t('Canvas · {name} +{count}', { name, count: keys.length - 1 })
  const chip = el('button', 'chip chip--btn shelf-share shelf-share--canvas')
  chip.type = 'button'
  chip.dataset.guest = 'canvas-on'
  chip.dataset.part = 'share'
  chip.setAttribute('aria-pressed', String(canvasOpen))
  chip.title = canvasOpen ? t('On your stage') : t('Open the shared canvas')
  chip.setAttribute('aria-label', words + ', ' + chip.title)
  chip.append(icon('canvas'), el('span', 'shelf-share__words', words))
  chip.addEventListener(
    'click',
    safely(() => {
      if (!canvasOpen) toggleCanvas(true)
    })
  )
  return chip
}

export function canvasPeer(key, here) {
  if (typeof key !== 'string') return
  if (here) onCanvas.set(key, Date.now())
  else onCanvas.delete(key)
  if (roomId && canvasSign() !== canvasSaid) paintShelf()
}

// The asks chip's Show: the panel, with who waits on top, in view
function showAsks() {
  if (stageView.expanded) endFullScreen()
  showTab(panelTab)
  root.querySelector('.call-asks')?.scrollIntoView?.({ block: 'start' })
  root.querySelector('.call-asks .call-asks__admit')?.focus({ preventScroll: true })
}

function handChip() {
  const mine = hands().find((person) => person.me)
  if (!mine) return null
  const place = ordinal(mine.n)
  const words = t('Your hand is up · {place} in line', { place })
  const chip = el('div', 'shelf-chip call-myhand has-page')
  chip.dataset.guest = 'hand'
  chip.setAttribute('role', 'group')
  chip.setAttribute('aria-label', words)
  const mark = el('span', 'call-myhand__icon')
  mark.append(icon('hand'))
  const text = el('span', 'shelf-chip__text')
  const where = el('span', 'shelf-chip__what')
  where.append(el('span', 'shelf-chip__page mono', t('{place} in line', { place })))
  text.append(el('span', 'shelf-chip__who', t('Your hand is up')), where)
  const lower = el('button', 'btn btn--sm btn--quiet call-myhand__lower', t('Lower'))
  lower.type = 'button'
  lower.dataset.part = 'lower'
  lower.title = words
  lower.setAttribute('aria-label', t('Lower your hand'))
  lower.addEventListener(
    'click',
    safely(() => setHand(false))
  )
  chip.append(mark, text, lower)
  return chip
}

// held: its dot was already there, so a redraw doesn't play its scale-in again
function guestChip(guest, held) {
  const name = nameOf(guest.by)
  const kept = !!shelf.kept[guest.by]
  const words = kept
    ? t('{name}’s shares stay minimized', { name })
    : guest.kind === 'deck'
      ? t('{name} is presenting', { name })
      : t('{name} is sharing their screen', { name })
  const counted = guest.kind === 'deck' && guest.page > 0 && guest.pages > 0
  const page = counted ? guest.page + ' / ' + guest.pages : null
  const said = [words]
  if (counted) said.push(t('Page {page} of {pages}', { page: guest.page, pages: guest.pages }))
  if (counted && guest.fresh) said.push(t('New page'))
  return chipView({
    id: guest.id,
    by: guest.by,
    kind: guest.kind,
    words,
    page,
    note: kept ? t('Opens here only when you ask.') : null,
    fresh: guest.fresh,
    held,
    kept,
    label: said.join(', '),
    action: t('Show'),
    run: () => showOnStage(guest.id),
    menu: (anchor) => chipMenu(anchor, guest)
  })
}

// The board's presence says who leads it, not which frame they are on: no number
function canvasChip(key) {
  const words = t('{name} is presenting on the canvas', { name: nameOf(key) })
  return chipView({
    id: 'canvas',
    by: key,
    kind: 'canvas',
    words,
    invite: true,
    label: words,
    action: t('Open'),
    run: () => toggleCanvas(true)
  })
}

function chipView({
  id,
  by,
  kind,
  words,
  page,
  note,
  fresh,
  held,
  kept,
  invite,
  label,
  action,
  run,
  menu
}) {
  const chip = el(
    'div',
    'shelf-chip' +
      (fresh ? ' is-new' : '') +
      (kept ? ' shelf-chip--kept' : '') +
      (invite ? ' shelf-chip--invite' : '') +
      (page ? ' has-page' : '')
  )
  chip.dataset.guest = id
  chip.setAttribute('role', 'group')
  chip.setAttribute('aria-label', label)
  const person = who(roomId, by)
  const face = el('span', 'shelf-chip__face')
  const mark = el('span', 'shelf-chip__kind')
  mark.append(icon(kind === 'deck' ? 'document' : kind === 'canvas' ? 'canvas' : 'screenShare'))
  face.append(
    avatar({
      key: by,
      name: person.name || person.tag || tagOf(by),
      look: person.look ?? 0,
      size: 26
    }),
    mark
  )
  const text = el('span', 'shelf-chip__text')
  text.append(el('span', 'shelf-chip__who', words))
  const what = el('span', 'shelf-chip__what')
  if (page) what.append(el('span', 'shelf-chip__page mono', page))
  if (fresh) {
    const dot = el('i', 'shelf-chip__new' + (held ? ' is-held' : ''))
    dot.setAttribute('aria-hidden', 'true')
    what.append(dot)
  }
  if (!page && !fresh && note) what.append(el('span', 'shelf-chip__note', note))
  if (what.childElementCount > 0) text.append(what)
  const show = el('button', 'btn btn--sm shelf-chip__show', action)
  show.type = 'button'
  show.dataset.part = 'show'
  show.title = [words, page].filter(Boolean).join(' · ') // the words, when the header is narrow
  show.addEventListener('click', safely(run))
  show.addEventListener(
    'focus',
    safely(() => {
      if (!refocusing) seen(id) // the keyboard put back after a redraw is no look
    })
  )
  chip.addEventListener(
    'mouseenter',
    safely(() => seen(id))
  )
  chip.append(face, text, show)
  if (menu) {
    const more = el('button', 'btn btn--sm btn--icon btn--quiet shelf-chip__more')
    more.type = 'button'
    more.dataset.part = 'more'
    more.setAttribute('aria-label', t('More'))
    more.setAttribute('aria-haspopup', 'menu')
    more.title = t('More')
    more.append(icon('more'))
    more.addEventListener(
      'click',
      safely(() => menu(more))
    )
    chip.append(more)
  }
  return chip
}

function chipMenu(anchor, guest) {
  const kept = !!shelf.kept[guest.by]
  showMenu(
    anchor,
    [
      {
        label: t('Show it on my stage'),
        icon: 'restore',
        hint: SHORTCUT,
        className: 'shelf-menu__show',
        run: () => showOnStage(guest.id)
      },
      {
        label: t('Keep {name}’s shares minimized for this call', { name: nameOf(guest.by) }),
        checked: kept,
        className: 'shelf-menu__keep',
        run: () => {
          setKeep(guest.by, !kept)
          chipOf(guest.id)?.querySelector('.shelf-chip__more')?.focus()
        }
      },
      { separator: true },
      { note: t('Something new from someone else still opens once.') }
    ],
    { align: 'end' }
  )
}

export function chipOf(id) {
  return root.querySelector(`.call__header [data-guest="${window.CSS.escape(id)}"]`)
}

// The header's chips drawn again on their own, the keyboard kept where it was
export function paintShelf() {
  if (!roomId || lobby) return
  const header = root.querySelector('.call__header')
  if (!header) return
  const focused = shelfFocus()
  const old = header.querySelector('.shelf')
  const next = attempt(shelfView, null)
  if (old && next) old.replaceWith(next)
  else if (old) old.remove()
  else if (next) header.insertBefore(next, header.querySelector('.call__panel-btn'))
  attempt(fitShelf)
  if (focused) refocusShelf(focused)
}

export function shelfFocus() {
  const active = document.activeElement
  const chip = active?.closest?.('.call__header .shelf-chip, .call__header .shelf-share')
  return chip ? { guest: chip.dataset.guest, part: active.dataset.part } : null
}

export function refocusShelf({ guest, part }) {
  if (!part) return
  refocusing = true
  try {
    const chip = chipOf(guest)
    const target = chip?.dataset.part === part ? chip : chip?.querySelector(`[data-part="${part}"]`)
    target?.focus({ preventScroll: true })
  } finally {
    refocusing = false
  }
}

// A header short of room drops the chips' words first, then the page, keeping the face and Show
export function fitShelf() {
  const header = root.querySelector('.call__header')
  const box = header?.querySelector('.shelf')
  const title = header?.querySelector('.call__title')
  if (!box || !title) return
  for (const tier of ['0', '1', '2']) {
    box.dataset.fit = tier
    if (title.getBoundingClientRect().width >= TITLE_MIN) return
  }
}
