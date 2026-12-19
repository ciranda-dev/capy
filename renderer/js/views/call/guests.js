// What someone else puts on your stage (their screen, their PDF): it takes the stage once, folds
// into the header and comes back. Nothing of it is sent
import * as router from '../../router.js'
import { getMe } from '../../me.js'
import { toast } from '../../ui/toast.js'
import { MARK_KEYS } from './marks.js'
import {
  emptyShelf,
  syncShelf,
  minimizeGuest,
  showGuest,
  seeGuest,
  keepFolded,
  guestOf,
  latestGuest,
  foldedGuests
} from './shelf.js'
import { secureOf } from '../chat/secure.js'
import { attempt, safely } from '../../safe.js'
import { chose } from './stage-view.js'
import { t } from '../../i18n.js'
import { deck, roomId, el, scheduleRender, root, render, follow } from '../call.js'
import { toggleCanvas, canvasOpen, canvas } from './canvas-notes.js'
import { paintShelf, chipOf } from './chips.js'
import { lobby } from './join.js'
import { people, devices, calls, nameOf } from './people.js'
import { stageView, endFullScreen } from './zoom-tools.js'

export let pinned = null // id of the pinned tile, if any
let pinnedByYou = false // you pinned a tile: a share starting doesn't take the stage from it
export let shelf = emptyShelf() // what others put on your stage, and what you folded into the header
let ownPin = null // the tile you had pinned before a guest was shown over it: folding gives it back
let announcer = null // what folding and unfolding did, said to a screen reader

export const FOLD_MS = 240
const SHOW_MS = 200

// What the stage shows: not what you folded into the header
export function tiles() {
  const folded = new Set(foldedGuests(shelf).map((guest) => guest.id))
  return stageItems().filter((item) => !folded.has(item.id))
}

// Everything that could be on the stage, folded or not: shared things first
export function stageItems() {
  const list = people()
  const screens = list
    .filter((person) => person.screen)
    .map((person) => ({ id: 'screen:' + person.key, kind: 'screen', person }))
  const shown = deck.view
  const documents = shown ? [{ id: 'deck:' + shown.deck, kind: 'deck', view: shown }] : []
  // your other devices in the call, each a tile that says it is yours, never someone else
  const me = getMe()
  const yours = me
    ? (devices.get(roomId) || []).map((device, i) => ({
        id: 'device:' + i,
        kind: 'person',
        person: {
          ...me,
          me: false,
          device: true,
          speaking: device.speaking === true,
          video: device.video === true,
          screen: false,
          handAt: null,
          quality: null,
          group: null
        }
      }))
    : []
  return [
    ...documents,
    ...screens,
    ...list.map((person) => ({ id: 'person:' + person.key, kind: 'person', person })),
    ...yours
  ]
}

// Your own share takes your stage, unless you chose what you look at
export function presentOnStage(key) {
  if (viewerChose()) return
  pinned = 'screen:' + key
}

// A tile you pinned, two side by side, one full screen or zoomed: nothing new takes your stage
function viewerChose() {
  return chose(stageView, {
    pinnedByYou,
    onStage: [pinned, stageView.beside, stageView.expanded].filter(Boolean)
  })
}

export function mountGuests() {
  announcer = el('p', 'visually-hidden')
  announcer.setAttribute('role', 'status')
  announcer.setAttribute('aria-live', 'polite')
  document.body.append(announcer)
  document.addEventListener('keydown', safely(onCallKey))
}

// What goes on the main place, over the tile you had pinned (which folding it again gives back)
export function pinOver(id, byYou) {
  if (pinned === id) return
  if (pinnedByYou && pinned) ownPin = pinned
  pinned = id
  pinnedByYou = byYou
}

// They left, or stopped sharing: the stage goes back to everyone
export function unpinGone(list) {
  if (pinned && !list.some((item) => item.id === pinned)) {
    pinned = null
    pinnedByYou = false
  }
}

// Each call starts even: nothing pinned, nothing folded
export function resetGuests() {
  pinned = null
  pinnedByYou = false
  endGuests()
}

export function endGuests() {
  shelf = emptyShelf()
  ownPin = null
}

// Screens of the whole call, so a break doesn't reopen one; the PDF last, so it wins the stage
export function guestList() {
  const list = []
  for (const person of calls.get(roomId) || []) {
    if (person.me || !person.screen) continue
    list.push({ id: 'screen:' + person.key, kind: 'screen', by: person.key, sig: 'screen' })
  }
  const view = deck.view
  if (view && !view.mine && typeof view.by === 'string') {
    list.push({
      id: 'deck:' + view.deck,
      kind: 'deck',
      by: view.by,
      sig: 'deck:' + view.name + ':' + view.pages,
      page: view.page,
      pages: view.pages
    })
  }
  return list
}

// A new guest takes the stage once, or comes folded; one that went gives back your pinned tile
export function syncGuests() {
  const none = { opened: [], arrived: [], left: [] }
  if (!roomId) return none
  const step = attempt(() => syncShelf(shelf, guestList(), { pinnedByYou: viewerChose() }), null)
  if (!step) return none
  shelf = step.state
  for (const id of step.opened) pinned = id
  for (const item of step.arrived) {
    if (item.why === 'same') continue // the chip's dot says it, nothing is read out
    const name = nameOf(item.by)
    announce(
      item.kind === 'deck'
        ? t('{name} is presenting a PDF. Minimized; Show is in the header.', { name })
        : t('{name} is sharing their screen. Minimized; Show is in the header.', { name })
    )
  }
  for (const item of step.left) {
    if (item.minimized) announce(t('{name} stopped presenting.', { name: nameOf(item.by) }))
    if (item.id === pinned && ownPin) {
      pinned = ownPin
      pinnedByYou = true
      ownPin = null
    }
  }
  return step
}

// The presentation on the stage turned a page: only a folded one's chip changes
export function guestsMoved() {
  const step = syncGuests()
  if (step.opened.length || step.arrived.length || step.left.length) scheduleRender()
  else if (foldedGuests(shelf).length) paintShelf()
}

// The keyboard goes to the chip's Show, so Enter undoes it. The second time for the same person,
// theirs stay folded for the call
export function minimize(id) {
  const guest = guestOf(shelf, id)
  if (!roomId || !guest || guest.minimized) return
  const from = root.querySelector(`[data-tile="${window.CSS.escape(id)}"]`)?.getBoundingClientRect()
  const step = minimizeGuest(shelf, id)
  shelf = step.state
  if (pinned === id) {
    const back = ownPin && stageItems().some((item) => item.id === ownPin) ? ownPin : null
    pinned = back
    pinnedByYou = back !== null
    ownPin = null
  }
  render()
  const chip = chipOf(id)
  fold(from, chip?.getBoundingClientRect(), FOLD_MS)
  chip?.querySelector('.shelf-chip__show')?.focus()
  const name = nameOf(guest.by)
  announce(t('Minimized. {name} is still presenting; Show is in the header.', { name }))
  if (step.auto) {
    toast(t('{name}’s shares now stay minimized.', { name }), {
      action: { label: t('Undo'), run: () => setKeep(guest.by, false) },
      duration: 6000
    })
  }
}

export function showOnStage(id) {
  const guest = guestOf(shelf, id)
  if (!roomId || !guest) return
  const from = chipOf(id)?.getBoundingClientRect()
  shelf = showGuest(shelf, id)
  pinOver(id, false)
  render()
  const tile = root.querySelector(`[data-tile="${window.CSS.escape(id)}"]`)
  fold(from, tile?.getBoundingClientRect(), SHOW_MS)
  tile?.querySelector('.call__min')?.focus()
  announce(t('Back on your stage: {name}’s presentation.', { name: nameOf(guest.by) }))
}

// "Keep {name}'s shares minimized for this call", from the chip's menu or the toast's Undo
export function setKeep(by, on) {
  shelf = keepFolded(shelf, by, on)
  paintShelf()
}

// With no guest, the canvas someone leads
function toggleLatest() {
  const latest = latestGuest(shelf)
  if (latest && stageItems().some((item) => item.id === latest.id)) {
    if (latest.minimized) showOnStage(latest.id)
    else minimize(latest.id)
    return
  }
  if (canvasLeader()) toggleCanvas(!canvasOpen)
}

// Esc folds the topmost thing on the stage, one per press, never leaving the call nor closing a
// panel; Cmd/Ctrl+Shift+M works from anywhere in the call, typing included
function onCallKey(event) {
  if (!roomId || lobby || event.defaultPrevented || router.currentPane() !== 'call') return
  const mod = event.metaKey || event.ctrlKey
  const key = String(event.key || '').toLowerCase()
  if (mod && event.shiftKey && !event.altKey && (event.code === 'KeyM' || key === 'm')) {
    event.preventDefault()
    toggleLatest()
    return
  }
  const mark = Object.keys(MARK_KEYS).find(
    (kind) => event.code === MARK_KEYS[kind] || key === MARK_KEYS[kind].slice(3).toLowerCase()
  )
  if (mod && event.shiftKey && !event.altKey && mark && !secureOf(roomId)) {
    const button = root.querySelector('.call__mark--' + mark)
    if (button) {
      event.preventDefault()
      button.click()
      return
    }
  }
  if (event.key !== 'Escape' || mod || event.altKey || event.shiftKey) return
  if (document.querySelector('body > .menu, body > .call-react, body > .modal-overlay')) return
  if (stageView.expanded) {
    event.preventDefault()
    endFullScreen()
    render()
    return
  }
  const target = event.target
  const scene = root.querySelector('.call__scene')
  const onStage =
    target === document.body || target === document.documentElement || !!scene?.contains(target)
  if (!onStage) return
  if (follow.shown()) {
    event.preventDefault()
    follow.dismiss()
    return
  }
  if (canvasOpen) return
  const inTile = target.closest?.('.call__tile[data-guest]')?.dataset.guest
  const top = pinned && guestOf(shelf, pinned)?.minimized === false ? pinned : null
  const id = inTile || top
  if (!id) return
  event.preventDefault()
  minimize(id)
}

// Who leads the call's canvas (Follow me, Present) while it is not open here, if anyone else does
export function canvasLeader() {
  if (!canvas || !roomId || secureOf(roomId)) return null
  const key = attempt(() => canvas.board.leader?.() || null, null)
  if (!key) return null
  return (calls.get(roomId) || []).some((person) => person.key === key && !person.me) ? key : null
}

export function canvasLeaderChanged() {
  if (roomId && !canvasOpen) paintShelf()
}

// The chip was looked at: its dot goes
export function seen(id) {
  if (!guestOf(shelf, id)?.fresh) return
  shelf = seeGuest(shelf, id)
  paintShelf()
}

export function announce(text) {
  if (!announcer) return
  announcer.textContent = ''
  setTimeout(() => {
    announcer.textContent = text
  }, 60)
}

// A frame of the tile's size moves into the chip, or out of it, while the stage comes in under it
export function fold(from, to, ms) {
  if (!from || !to || !from.width || !to.width || document.hidden) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const ease =
    window.getComputedStyle(document.documentElement).getPropertyValue('--ease').trim() || 'ease'
  const frame = el('div', 'call-fold')
  frame.setAttribute('aria-hidden', 'true')
  document.body.append(frame)
  const box = (r, radius) => ({
    left: r.left + 'px',
    top: r.top + 'px',
    width: r.width + 'px',
    height: r.height + 'px',
    borderRadius: radius
  })
  // each end's own radius, so the frame never swells into an oval on the way
  const radius = (r) => (r.height <= 60 ? r.height / 2 : 24) + 'px'
  const motion = frame.animate(
    [
      { ...box(from, radius(from)), opacity: 0.9 },
      { ...box(to, radius(to)), opacity: 0.35 }
    ],
    { duration: ms, easing: ease, fill: 'forwards' }
  )
  const done = () => frame.remove()
  motion.onfinish = done
  motion.oncancel = done
  setTimeout(done, ms + 200) // a window in the background may never finish it
  root.querySelector('.call__scene > :first-child')?.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: ms / 2,
    delay: ms / 2,
    fill: 'backwards'
  })
}

// A presentation that starts takes the stage: yours always, anyone else's as a guest
export function presentDeck() {
  const shown = deck.view
  if (shown?.mine && !viewerChose()) pinned = 'deck:' + shown.deck
  syncGuests()
  if (roomId) scheduleRender()
}

export function togglePin(id) {
  pinned = pinned === id ? null : id
  pinnedByYou = pinned !== null
  render()
  root.querySelector(`[data-tile="${window.CSS.escape(id)}"] .call__pin`)?.focus()
}
