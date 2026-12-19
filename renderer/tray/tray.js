// The menu-bar popover: who you are, unread rooms, and the app's commands. Its state comes from the chat window
// through the main process (electron/shell.js). While Capy is locked main sends only { locked: true } and the popover
// says so, with Open Capy and Quit Capy: nothing of the person, their rooms or their status (and main refuses the
// rest). The window's privacy screen holds here too (`state.privacy`, the window is its one switch): your name and the
// unread rooms' names and letters are decoys (js/decoy.js), blurred by privacy.css, while the counts, your status and
// the commands stay; the pointer or the keyboard on your row or a room's shows that row until it leaves
import { avatar } from '../js/ui/avatar.js'
import { icon } from '../js/ui/icons.js'
import { t } from '../js/i18n.js'
import * as decoy from '../js/decoy.js'

const tray = window.tray
const card = document.getElementById('card')
const ROWS = '.pop__me, .pop__room' // what names someone, shown one at a time
let state = null
let copiedUntil = 0 // the invite row says Copied until then, across re-renders
let shown = null // the row the pointer or the focus shows ('me' or a room's id), across re-renders

function shortcut(state, key) {
  if (state.isMac) {
    return { new: '⌘N', invite: '⌘⇧I', open: '⌘O', settings: '⌘,', privacy: '⌘⇧E', quit: '⌘Q' }[key]
  }
  return {
    new: 'Ctrl+N',
    invite: 'Ctrl+Shift+I',
    open: 'Ctrl+O',
    settings: 'Ctrl+,',
    privacy: 'Ctrl+Shift+E',
    quit: ''
  }[key]
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function item(label, keys, onClick, { disabled = false } = {}) {
  const button = el('button', 'pop__item')
  button.type = 'button'
  button.setAttribute('role', 'menuitem')
  button.disabled = disabled
  button.append(el('span', 'pop__label', label))
  if (keys) button.append(el('span', 'pop__keys', keys))
  button.addEventListener('click', onClick)
  return button
}

function divider() {
  const line = el('div', 'pop__divider')
  line.setAttribute('role', 'separator')
  return line
}

function header(state) {
  const row = el('div', 'pop__me')
  row.dataset.row = 'me'
  const me = state.me
  row.append(avatar({ name: me?.name || 'Capy', look: me?.look ?? 0, size: 34 }))
  const text = el('div', 'pop__who')
  const name = el('div', 'pop__name', me?.name || 'Capy') // no #tag: names show without one
  // The people of your rooms connected to this device now (chat/alerts.js counts them), as the
  // sidebar says it: only they can be known, never who is "online" anywhere
  const online =
    state.peers === 1
      ? t('1 person connected')
      : t('{count} people connected', { count: state.peers })
  const status = !me
    ? el('div', 'pop__status', t('Set up your identity to start'))
    : state.connected
      ? el('div', 'pop__status pop__status--on', online)
      : el('div', 'pop__status', t('Nobody else connected'))
  text.append(name, status)
  row.append(text)
  return row
}

function unreadRooms(state) {
  const section = document.createDocumentFragment()
  section.append(el('div', 'pop__heading', t('Unread')))
  for (const room of state.unread) {
    const button = el('button', 'pop__item pop__room')
    button.type = 'button'
    button.setAttribute('role', 'menuitem')
    button.dataset.row = String(room.roomId)
    button.append(avatar({ name: room.name, look: room.look, size: 26 }))
    button.append(el('span', 'pop__label', room.name || t('Room')))
    button.append(el('span', 'pop__count', room.count > 99 ? '99+' : String(room.count)))
    button.addEventListener('click', () => tray.command({ type: 'open-room', roomId: room.roomId }))
    section.append(button)
  }
  return section
}

function dndItem(state) {
  const button = el('button', 'pop__item')
  button.type = 'button'
  button.setAttribute('role', 'menuitemcheckbox')
  button.setAttribute('aria-checked', String(state.dnd))
  button.append(el('span', 'pop__label', t('Do not disturb')))
  const knob = el('span', 'switch switch--sm')
  knob.setAttribute('aria-hidden', 'true')
  knob.setAttribute('aria-checked', String(state.dnd))
  button.append(knob)
  button.addEventListener('click', () => {
    state.dnd = !state.dnd
    tray.command({ type: 'toggle-dnd', value: state.dnd })
    render()
  })
  return button
}

// the privacy screen, for the people passing behind you: the same eye as the sidebar
function privacyItem(state) {
  const button = el('button', 'pop__item')
  button.type = 'button'
  button.setAttribute('role', 'menuitemcheckbox')
  button.setAttribute('aria-checked', String(!!state.privacy))
  button.append(el('span', 'pop__label', t('Privacy screen')))
  button.append(el('span', 'pop__keys', shortcut(state, 'privacy')))
  const knob = el('span', 'switch switch--sm')
  knob.setAttribute('aria-hidden', 'true')
  knob.setAttribute('aria-checked', String(!!state.privacy))
  button.append(knob)
  button.addEventListener('click', () => {
    tray.command({ type: 'toggle-privacy' })
  })
  return button
}

// your status, and the picker it opens in the window
function statusItem(state) {
  const button = el('button', 'pop__item')
  button.type = 'button'
  button.setAttribute('role', 'menuitem')
  const now = state.status?.now || 'active'
  button.append(el('span', 'pop__label', t('Status')))
  const value = el('span', 'pop__status-value')
  value.append(el('span', 'pop__dot pop__dot--' + now), statusName(now))
  button.append(value)
  button.addEventListener('click', () => tray.command({ type: 'open-status' }))
  return button
}

function statusName(now) {
  if (now === 'away') return t('Away')
  if (now === 'busy') return t('Busy')
  if (now === 'invisible') return t('Invisible')
  return t('Active')
}

// Locked: that it is, Open Capy (the window, whose lock screen is up) and Quit Capy
function renderLocked(state, focused) {
  const row = el('div', 'pop__me')
  const badge = el('span', 'pop__lock')
  badge.append(icon('lock'))
  const text = el('div', 'pop__who')
  text.append(el('div', 'pop__name', t('Capy is locked')))
  row.append(badge, text)
  const open = item(t('Open Capy'), shortcut(state, 'open'), () => tray.command({ type: 'open' }))
  const quit = item(t('Quit Capy'), shortcut(state, 'quit'), () => tray.command({ type: 'quit' }))
  open.dataset.key = 'open'
  quit.dataset.key = 'quit'
  card.append(row, divider(), open, quit)
  if (focused) card.querySelector(`[data-key="${focused}"]`)?.focus()
  requestAnimationFrame(() => tray.resize(card.getBoundingClientRect().height + 16))
}

function render() {
  if (!state) return
  const focused = document.activeElement?.dataset?.key
  card.replaceChildren()
  const hidden = !state.locked && !!state.privacy
  document.documentElement.classList.toggle('privacy-on', hidden)
  if (!hidden) shown = null
  if (state.locked) {
    renderLocked(state, focused)
    return
  }
  card.append(header(state), divider())

  if (state.me && state.unread.length > 0) card.append(unreadRooms(state), divider())

  const newRoom = item(
    t('New room'),
    shortcut(state, 'new'),
    () => tray.command({ type: 'new-room' }),
    {
      disabled: !state.me
    }
  )
  const copied = Date.now() < copiedUntil
  const invite = item(
    t('Copy invite to current room'),
    copied ? t('Copied') : shortcut(state, 'invite'),
    () => {
      tray.command({ type: 'copy-invite' })
      if (!state.hasInvite) return
      // Copied right here: say so on the row itself, like the copy buttons
      copiedUntil = Date.now() + 1600
      render()
      setTimeout(render, 1650)
    },
    { disabled: !state.me || !state.currentRoomId }
  )
  if (copied) invite.classList.add('pop__item--done')
  newRoom.dataset.key = 'new'
  invite.dataset.key = 'invite'
  card.append(newRoom, invite, dndItem(state), statusItem(state), privacyItem(state), divider())

  const open = item(t('Open Capy'), shortcut(state, 'open'), () => tray.command({ type: 'open' }))
  const settings = item(t('Settings…'), shortcut(state, 'settings'), () =>
    tray.command({ type: 'open-settings' })
  )
  const quit = item(t('Quit Capy'), shortcut(state, 'quit'), () => tray.command({ type: 'quit' }))
  open.dataset.key = 'open'
  settings.dataset.key = 'settings'
  quit.dataset.key = 'quit'
  card.append(open, settings, quit)

  if (focused) card.querySelector(`[data-key="${focused}"]`)?.focus()
  if (hidden) conceal()
  // The window fits the card, plus the margin its shadow needs
  requestAnimationFrame(() => tray.resize(card.getBoundingClientRect().height + 16))
}

// The privacy screen: every name in the card a decoy, but the row shown now; a room's row, a menu item named by its
// words, says 'Hidden' to a screen reader instead
function conceal() {
  for (const row of card.querySelectorAll(ROWS)) {
    if (row.dataset.row === shown) row.classList.add('is-revealed')
  }
  decoy.hide(card)
  for (const row of card.querySelectorAll('.pop__room')) label(row)
}

function label(row) {
  if (row.classList.contains('is-revealed')) row.removeAttribute('aria-label')
  else row.setAttribute('aria-label', t('Hidden'))
}

// The pointer or the keyboard's focus on your row or a room's shows it, and the others hide
function show(row) {
  if (!state?.privacy || state.locked) return
  for (const other of card.querySelectorAll(ROWS)) {
    if (other !== row && other.classList.contains('is-revealed')) hide(other)
  }
  shown = row.dataset.row
  row.classList.add('is-revealed')
  decoy.show(row)
  if (row.matches('.pop__room')) label(row)
}

function hide(row) {
  if (shown === row.dataset.row) shown = null
  row.classList.remove('is-revealed')
  if (!state?.privacy || state.locked) return
  decoy.hide(card) // the row's words, read in the card (a room's name is `.pop__room .pop__label`)
  if (row.matches('.pop__room')) label(row)
}

function enter(event) {
  const row = event.target?.closest?.(ROWS)
  if (row && card.contains(row)) show(row)
}

function leave(event) {
  const row = event.target?.closest?.(ROWS)
  if (!row || row.contains(event.relatedTarget)) return
  hide(row)
}

// Nothing stays shown once the pointer is out of the card or the popover closes
function leaveAll() {
  for (const row of card.querySelectorAll('.is-revealed')) hide(row)
  shown = null
}

document.addEventListener('pointerover', enter)
document.addEventListener('pointerout', leave)
document.addEventListener('focusin', enter)
document.addEventListener('focusout', leave)
document.documentElement.addEventListener('mouseleave', leaveAll)
window.addEventListener('blur', leaveAll)

// Arrow keys move between items, Escape closes, like a native menu
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    tray.command({ type: 'close' })
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  const items = [...card.querySelectorAll('.pop__item:not(:disabled)')]
  const index = items.indexOf(document.activeElement)
  const next = event.key === 'ArrowDown' ? index + 1 : index - 1
  items[(next + items.length) % items.length]?.focus()
})

tray.onState((next) => {
  state = next
  render()
})

tray.getState().then((next) => {
  if (next && !state) {
    state = next
    render()
  }
})
