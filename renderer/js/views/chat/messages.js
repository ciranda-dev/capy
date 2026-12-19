// The open room's message list: it pages older messages in as you scroll up, and holds its place
// while rows take their size (ui/follow-scroll.js)
import * as bus from '../../bus.js'
import * as events from '../../events.js'
// still loaded here, so every module loads in the order it did
import '../../settings.js'
import * as router from '../../router.js'
import * as afterCall from '../../after-call.js'
import * as found from '../../found.js'
import { icon } from '../../ui/icons.js'
// still loaded here, so every module loads in the order it did
import '../../ui/veil.js'
import { heldTop, holdAfterScroll } from '../../ui/follow-scroll.js'
import { t, rtl } from '../../i18n.js'
// still loaded here, so every module loads in the order it did
import '../../me.js'
import { h } from './dom.js'
import { attempt, report, safely } from '../../safe.js'
// still loaded here, so every module loads in the order it did
import '../../ui/duration.js'
import { sinceOf } from './format.js'
import { MAX_RENDERED, PAGE, setLastRead, inMainChat } from './state.js'
// still loaded here, so every module loads in the order it did
import './clips.js'
import { closeTranscripts } from './voice.js'
import { onSendsChange } from './files.js'
// still loaded here, so every module loads in the order it did
import '../schedule/card.js'
import { openReactions, closeReactions } from './reactions.js'
import { mountWho, closeWho, syncWho } from './who.js'
import { startReply } from './replies.js'
// still loaded here, so every module loads in the order it did
import './mentions.js'
import './linkpreview.js'
import './invitecard.js'
import { onStickersLoaded } from './stickers.js'
import { showMenu } from './popups.js'
// still loaded here, so every module loads in the order it did
import './modal.js'
import { onChange as onUpcoming } from '../schedule/state.js'
// still loaded here, so every module loads in the order it did
import '../call/next-meeting.js'
import '../../copy.js'
import '../../code.js'
import { selectedText } from './copytext.js'
// still loaded here, so every module loads in the order it did
import './secure.js'
import '../../report-rules.js'
import '../../ui/report-abuse.js'
import { onBallots } from '../../ballots.js'
import { closeVoters } from './roompoll.js'
// still loaded here, so every module loads in the order it did
import '../schedule/proposal.js'
import { mayEdit } from './edit-rules.js'
import { onTranslations } from './translate.js'
// still loaded here, so every module loads in the order it did
import '../../translate-model.js'
import { rows, typingRow } from './rows.js'
import { menuItems, togglePin, mountContextMenu } from './messagemenu.js'

export let ui = null
export let room = null
let onRead = null
let target = null // the message the hover toolbar is on
let pointer = null // where the pointer is over the list, as { x, y }
let pendingJump = null // a message to show once older pages bring it in
// What the list keeps in place while rows take their size: 'bottom', 'divider' or null; ownTop
// is the list's own last scrollTop, to tell its scroll from the reader's
let hold = null
let ownTop = null
let watch = null // a ResizeObserver on the list and its rows

onSendsChange((started) => {
  if (room) render(started || atEnd() ? 'bottom' : 'keep')
})

onStickersLoaded(() => {
  if (room) render('keep')
})

onUpcoming(() => {
  if (room?.history.some((message) => message.meeting || message.proposal)) render('keep')
})

onBallots(({ roomId }) => {
  if (room?.id === roomId) render('keep')
})

for (const on of [afterCall.onChange, found.onChange]) {
  on((callId) => {
    if (room && (callId === null || room.calls.some((call) => call.id === callId))) render('keep')
  })
}

onTranslations(() => {
  if (room) render('keep')
})

events.on('minutes-progress', ({ callId }) => {
  if (room?.calls.some((call) => call.id === callId)) render('keep')
})

// callbacks: { onRead(room) }, called once the room is read up to its newest message
export function mountMessages(wrap, callbacks) {
  onRead = callbacks.onRead
  const list = h('ol', { class: 'messages', 'aria-live': 'polite', 'aria-label': t('Messages') })
  const jump = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--round jump',
      'aria-label': t('Jump to latest'),
      title: t('Jump to latest'),
      hidden: true
    },
    icon('arrowDown')
  )
  const actions = h(
    'div',
    { class: 'bubble-actions', role: 'toolbar', 'aria-label': t('Message actions'), hidden: true },
    actionButton('smilePlus', t('React'), (button) => openReactions(button, room, target)),
    actionButton('reply', t('Reply'), () => replyTo(target))
  )
  const more = messageMenuButton()
  actions.append(more)
  wrap.replaceChildren(list, actions, jump)
  ui = { list, jump, actions, more }
  // Rows that take their size late, or a list first drawn with no height, keep the hold
  if (typeof window.ResizeObserver === 'function') {
    watch = new window.ResizeObserver(safely(keepHold))
    watch.observe(list)
  }
  mountWho(list, () => room)

  mountContextMenu()

  // A copy of messages gives their words, not the layout; a secure room stopped it already
  document.addEventListener('copy', (event) => {
    if (event.defaultPrevented || !event.clipboardData) return
    const text = attempt(() => selectedText(window.getSelection()), null)
    if (!text) return
    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
  })

  list.addEventListener('scroll', () => {
    if (!room) return
    hold = holdAfterScroll(hold, boxOf(list), ownTop)
    if (list.scrollTop < 120) loadOlder()
    else if (isNearBottom()) trimTop()
    updateJump()
    maybeRead()
    followPointer()
  })
  jump.addEventListener('click', () => {
    if (!room) return
    room.first = Math.max(room.first, room.history.length - MAX_RENDERED, 0)
    render('bottom')
    maybeRead()
  })

  // One toolbar for every bubble, moved to the one under the pointer or with focus
  list.addEventListener('mouseover', (event) => {
    const bubble = event.target.closest('.bubble')
    if (!bubble || bubble.contains(actions)) return
    placeActions(bubble)
  })
  list.addEventListener('focusin', (event) => {
    const bubble = event.target.closest('.bubble')
    if (bubble) placeActions(bubble)
  })
  // P pins, R replies, T opens the thread and E edits the focused message
  list.addEventListener('keydown', (event) => {
    const bubble = event.target.closest('.bubble')
    if (!bubble || event.metaKey || event.ctrlKey || event.altKey) return
    if (bubble.classList.contains('bubble--gone')) return // deleted, or not here yet
    const key = event.key.toLowerCase()
    if (key !== 'p' && key !== 'r' && key !== 't' && key !== 'e') return
    if (key === 'e') {
      const message = room?.history.find((item) => item.id === bubble.dataset.id)
      if (!message || mayEdit(room, message) !== 'yes') return
      event.preventDefault()
      events.emit('edit-message', { roomId: room.id, id: message.id, thread: false })
      return
    }
    event.preventDefault()
    if (key === 'p') togglePin(bubble.dataset.id)
    else if (key === 'r') replyTo(bubble.dataset.id)
    else openThreadFor(bubble.dataset.id)
  })
  setInterval(refreshSince, 30 * 1000)
  setInterval(askLockedOnScreen, 30 * 1000)
  // Where the pointer is, since a scroll moves the bubbles under it and sends no event
  wrap.addEventListener(
    'mousemove',
    (event) => {
      pointer = { x: event.clientX, y: event.clientY }
    },
    { passive: true }
  )
  wrap.addEventListener('mouseleave', () => {
    pointer = null
    actions.hidden = true
  })
  window.addEventListener('focus', maybeRead)
}

function actionButton(name, label, run) {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--quiet bubble-actions__btn',
      'aria-label': label,
      title: label
    },
    icon(name)
  )
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    if (target) run(button)
  })
  return button
}

function replyTo(id) {
  const message = room?.history.find((item) => item.id === id)
  if (message) startReply(room, message)
}

function openThreadFor(id) {
  const message = room?.history.find((item) => item.id === id)
  if (message) events.emit('open-thread', { roomId: room.id, id: message.thread || message.id })
}

// A scroll under a still pointer sends no mouse event: the toolbar follows the bubble now under it
function followPointer() {
  if (!pointer || ui.actions.hidden) return
  const under = document.elementFromPoint(pointer.x, pointer.y)
  const bubble = under?.closest('.bubble')
  if (bubble && ui.list.contains(bubble)) return placeActions(bubble)
  if (under && ui.actions.contains(under) && target) {
    const mine = [...ui.list.querySelectorAll('.bubble')].find((item) => item.dataset.id === target)
    if (mine) return placeActions(mine)
  }
  ui.actions.hidden = true
}

function placeActions(bubble) {
  target = bubble.dataset.id
  if (bubble.classList.contains('bubble--gone')) {
    ui.actions.hidden = true // nothing to do with a deleted message, or one not here yet
    return
  }
  placeMenu(target)
  const wrapBox = ui.list.parentElement.getBoundingClientRect()
  const box = bubble.getBoundingClientRect()
  const mine = bubble.classList.contains('bubble--mine')
  // Never over the room's header, nor on a bubble whose end alone shows (it would cover reactions)
  const top = box.top - wrapBox.top - 18
  if (box.bottom - wrapBox.top < Math.min(64, box.height / 2)) {
    ui.actions.hidden = true
    return
  }
  ui.actions.hidden = false
  const width = ui.actions.offsetWidth
  ui.actions.style.top = Math.max(4, top) + 'px'
  // The bar hangs off the bubble's edge that faces the middle of the room
  const atLeft = mine !== rtl
  ui.actions.style.left =
    (atLeft ? box.left - wrapBox.left - width + 24 : box.right - wrapBox.left - 24) + 'px'
  if (atLeft) ui.actions.style.left = Math.max(8, box.left - wrapBox.left - width + 24) + 'px'
}

export function setRoom(next) {
  room = next
  pendingJump = null
  ui.actions.hidden = true
  closeReactions()
  closeWho()
  closeVoters()
  hold = null
  ownTop = null
  if (!room) {
    ui.list.replaceChildren()
    watchRows([])
    ui.jump.hidden = true
    return
  }
  room.first = Math.max(0, room.history.length - MAX_RENDERED)
  closeTranscripts()
  render('newest')
}

export function isNearBottom() {
  const list = ui.list
  return list.scrollHeight - list.scrollTop - list.clientHeight < 80
}

// A list with no height measures nothing, so its hold says where it is
function atEnd() {
  return ui.list.clientHeight > 0 ? isNearBottom() : hold === 'bottom'
}

// mode: 'bottom' (follow the conversation), 'keep' (don't move what's on screen),
// 'newest' (open the room at its NEW MESSAGES divider, or at the bottom)
export function render(mode = 'keep') {
  if (!room) return
  const list = ui.list
  const fromBottom = list.scrollHeight - list.scrollTop
  // Away from the bottom, 'keep' holds the first message on screen where it is
  const anchor = mode === 'keep' && !hold && !isNearBottom() ? anchorOf(list) : null
  let items
  try {
    items = rows(room)
  } catch (err) {
    report(err) // the list stays as it was, rather than going blank
    return
  }
  list.replaceChildren(...items)
  watchRows(items)
  // Set, not measured: a list drawn with no height loses any scroll, so the hold places it later
  if (mode === 'bottom') hold = 'bottom'
  else if (mode === 'newest') hold = list.querySelector('.new-divider') ? 'divider' : 'bottom'
  if (anchor && placeAnchor(list, anchor)) {
    // held
  } else if (!(hold && keepHold()) && list.clientHeight > 0) {
    list.scrollTop = list.scrollHeight - fromBottom
  }
  updateJump()
  hideStaleActions()
  syncWho()
}

// The list's scroll as ui/follow-scroll.js reads it
function boxOf(list) {
  return { top: list.scrollTop, height: list.scrollHeight, client: list.clientHeight }
}

// Remembers where, so the list's own scroll keeps the hold
function scrollListTo(top) {
  ui.list.scrollTop = top
  ownTop = ui.list.scrollTop
}

// The NEW MESSAGES line's top in the list's content, or null when it isn't drawn
function dividerTop(list) {
  const divider = list.querySelector('.new-divider')
  if (!divider) return null
  const view = list.getBoundingClientRect()
  return divider.getBoundingClientRect().top - view.top - list.clientTop + list.scrollTop
}

// Puts the list where it holds on every change of size; true when it could place something
function keepHold() {
  if (!room || !hold) return false
  const list = ui.list
  const divider = hold === 'divider' ? dividerTop(list) : null
  if (hold === 'divider' && divider === null) hold = null // the line isn't drawn any more
  const top = heldTop(hold, boxOf(list), divider)
  if (top === null) return false
  if (Math.abs(list.scrollTop - top) >= 1) scrollListTo(top)
  updateJump()
  return true
}

function watchRows(items) {
  if (!watch) return
  watch.disconnect()
  watch.observe(ui.list)
  for (const item of items) watch.observe(item)
}

// The first message on screen and how far below the list's top it starts
function anchorOf(list) {
  const top = list.getBoundingClientRect().top
  for (const element of list.querySelectorAll('.bubble[data-id]')) {
    const box = element.getBoundingClientRect()
    if (box.bottom > top + 1) return { id: element.dataset.id, offset: box.top - top }
  }
  return null
}

// Scrolls so the anchor is where it was; false when it isn't in the list any more
function placeAnchor(list, anchor) {
  const element = [...list.querySelectorAll('.bubble[data-id]')].find(
    (bubble) => bubble.dataset.id === anchor.id
  )
  if (!element) return false
  const top = list.getBoundingClientRect().top
  list.scrollTop += element.getBoundingClientRect().top - top - anchor.offset
  return true
}

// Follow if you were at the bottom or one of them is yours; a reply in a thread moves nothing
export function added(messages) {
  const shown = messages.filter(inMainChat)
  const follow = shown.some((message) => message.mine) || (shown.length > 0 && atEnd())
  render(follow ? 'bottom' : 'keep')
  if (follow) trimTop()
  maybeRead()
}

// At a start the last room opens before the worker sent its messages: it opens again
export function loaded() {
  if (!room) return
  room.first = Math.max(0, room.history.length - MAX_RENDERED)
  render('newest')
  maybeRead()
}

export function addedOlder() {
  render('keep')
  if (pendingJump) jumpTo(pendingJump)
}

// Scroll to a message and highlight it, paging back until it's loaded
export function jumpTo(id) {
  if (!room) return
  const index = room.history.findIndex((message) => message.id === id)
  if (index === -1) {
    if (room.reachedStart || room.history.length === 0) {
      pendingJump = null
      return
    }
    pendingJump = id
    if (!room.askedOlder) {
      room.askedOlder = true
      bus.send('older', { roomId: room.id, before: room.history[0].id })
    }
    return
  }
  pendingJump = null
  // A reply in a thread isn't in the list: its thread opens instead
  if (!inMainChat(room.history[index])) {
    events.emit('open-thread', { roomId: room.id, id: room.history[index].thread })
    return
  }
  hold = null
  if (index < room.first) {
    room.first = index
    render('keep')
  }
  const element = [...ui.list.querySelectorAll('.bubble')].find((b) => b.dataset.id === id)
  if (!element) return
  element.scrollIntoView({ block: 'center' })
  element.classList.remove('bubble--flash')
  void element.offsetWidth // restart the animation
  element.classList.add('bubble--flash')
  element.focus({ preventScroll: true })
}

function trimTop() {
  if (!room || room.history.length - room.first <= MAX_RENDERED) return
  room.first = room.history.length - MAX_RENDERED
  render('keep')
}

function loadOlder() {
  if (room.first > 0) {
    room.first = Math.max(0, room.first - PAGE)
    render('keep')
    return
  }
  if (room.askedOlder || room.reachedStart || room.history.length === 0) return
  room.askedOlder = true
  bus.send('older', { roomId: room.id, before: room.history[0].id })
}

function updateJump() {
  const end = hold === 'bottom' || isNearBottom()
  ui.jump.hidden = end && room.first >= room.history.length - MAX_RENDERED
}

// Only the main view reads: never behind the splash, the lock screen, onboarding or Settings
export function maybeRead() {
  if (!room || !document.hasFocus() || !isNearBottom()) return
  if (router.currentView() !== 'main') return
  if (!ui.list.offsetParent) return // the chat isn't on screen
  const newest = room.history[room.history.length - 1]
  if (!newest) return
  if (setLastRead(room, newest.id)) {
    bus.send('read', { roomId: room.id, until: newest.id })
    onRead(room)
  }
}

export function renderTyping() {
  if (!room) return
  const follow = atEnd()
  ui.list.querySelector('.typing')?.remove()
  const row = typingRow(room)
  if (row) ui.list.append(row)
  if (follow && ui.list.clientHeight > 0) scrollListTo(ui.list.scrollHeight)
}

function refreshSince() {
  if (!ui) return
  for (const element of ui.list.querySelectorAll('.thread-line__when')) {
    element.textContent = sinceOf(Number(element.dataset.at))
  }
}

// Messages on screen whose key hasn't come go first in the worker's next round of asking
function askLockedOnScreen() {
  if (!ui || !room || document.hidden) return
  const locked = new Set(room.history.filter((item) => item.locked).map((item) => item.id))
  if (locked.size === 0) return
  const box = ui.list.getBoundingClientRect()
  const ids = []
  for (const element of ui.list.querySelectorAll('.bubble--gone[data-id]')) {
    if (!locked.has(element.dataset.id)) continue
    const at = element.getBoundingClientRect()
    if (at.bottom > box.top && at.top < box.bottom) ids.push(element.dataset.id)
  }
  if (ids.length > 0) bus.send('want-keys', { roomId: room.id, ids: ids.slice(-200) })
}

function messageMenuButton() {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--quiet bubble-actions__btn',
      'aria-label': t('More'),
      title: t('More'),
      'aria-haspopup': 'menu'
    },
    icon('more')
  )
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    const message = target && room?.history.find((other) => other.id === target)
    if (message) showMenu(button, menuItems(message), { align: 'end' })
  })
  return button
}

function hideStaleActions() {
  const message = target && room.history.find((other) => other.id === target)
  if (!message || message.deleted || message.locked || message.refused) ui.actions.hidden = true
}

function placeMenu(id) {
  const message = room.history.find((other) => other.id === id)
  ui.more.hidden = !message || menuItems(message).length === 0
}
