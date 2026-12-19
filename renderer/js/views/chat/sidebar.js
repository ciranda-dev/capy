// The sidebar: room search, the rooms (pinned first, then by latest activity), the P2P status and
// your card; collapsed, the rail of avatars. The call view draws the call you're in above your card.
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import * as events from '../../events.js'
import * as router from '../../router.js'
import * as privacy from '../../privacy.js'
import { upcomingItems, joinable, onChange as onUpcoming } from '../schedule/state.js'
import { getMe } from '../../me.js'
import { icon, CAPY_MARK } from '../../ui/icons.js'
import { h, iconButton, personAvatar } from './dom.js'
import { report, listOf, attempt } from '../../safe.js'
// still loaded here, so every module loads in the order it did
import './popups.js'
import { openStatus, meStatusButton } from './status.js'
import * as myStatus from '../../status.js'
// still loaded here, so every module loads in the order it did
import './newroom.js'
import './leave.js'
import { mountUpdate } from './update-card.js'
import { mountLinuxStores } from './linux-stores.js'
import { mountReach } from './reach.js'
import { mountAskCards } from './ask-cards.js'
import { mountNudges } from './nudges.js'
// still loaded here, so every module loads in the order it did
import './rename.js'
import './ask-to-join.js'
import './record-rule.js'
import '../call/asks.js'
import './room-photo.js'
import { shortWhen } from './format.js'
// still loaded here, so every module loads in the order it did
import './files.js'
import './codeblock.js'
import '../../data/capy.js'
import { eraseClock } from './secure.js'
import {
  chat,
  rooms as allRooms,
  listedRooms,
  isPinnedRoom,
  roomOrder,
  peersOnline
} from './state.js'
import { drawRooms } from './room-rows.js'

const bridge = window.bridge
let api = null
let root = null
export let ui = null
let query = ''
// A room doesn't slide out from under the pointer: while it moves over the list, and for a
// moment after, the rooms keep their places, and the list catches up then (or as it leaves)
const AIM_MS = 1000
let aimedAt = 0
let shownOrder = [] // the room ids as last drawn
let catchUp = null
let flash = null // { key, at }: a row lit for a moment, a room id or 'pending' (a join)
const FLASH_MS = 2000
const TICK_MS = 15 * 1000 // how often the times in the list are written again

const isMac = (bridge.platform || navigator.platform || '').toLowerCase().startsWith('mac')

function logo() {
  const template = document.createElement('template')
  template.innerHTML = CAPY_MARK.replace('sticker__art', 'side__logo')
  return template.content.firstElementChild
}

// api: { openRoom(room), newRoom(anchor), copyInvite(room) }
export function mountSidebar(element, callbacks) {
  root = element
  api = callbacks
  root.classList.add('side-host')
  root.setAttribute('aria-label', t('Rooms'))

  const search = h('input', {
    class: 'input__control side__search-input',
    type: 'search',
    placeholder: t('Search rooms'),
    'aria-label': t('Search rooms'),
    autocomplete: 'off',
    spellcheck: 'false'
  })
  const collapse = iconButton('collapseSidebar', t('Collapse sidebar'), {
    class: 'btn btn--icon btn--quiet side__toggle'
  })
  // the privacy screen, for the people passing behind you
  const privacyButton = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--quiet side__privacy',
      'aria-label': t('Privacy screen'),
      title: t('Privacy screen'),
      dataset: { privacy: 'toggle' }
    },
    icon('eye')
  )
  const newRoom = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon side__new',
      'aria-label': t('New room'),
      title: t('New room')
    },
    icon('plus')
  )
  const searchGlass = icon('search')
  searchGlass.classList.add('input__icon')
  const list = h('ul', { class: 'side__rooms', role: 'list' })
  // Upcoming: every room's scheduled meetings, with what's on now
  const upcomingCount = h('span', { class: 'side__upcoming-count mono' })
  const upcoming = h(
    'button',
    { type: 'button', class: 'side__upcoming' },
    icon('calendar'),
    h('span', { class: 'side__upcoming-label' }, t('Upcoming')),
    upcomingCount
  )
  const emptyNote = h('p', { class: 'side__empty' })
  const status = h('p', { class: 'side__status' })
  // 'Update' beside the logo, the card above the peers line, and a dot in the rail (update-card.js)
  const updates = mountUpdate({ onReveal: () => setCollapsed(false) })
  // once, on the AppImage, that the Snap Store has Capy too (the AppImage keeps updating)
  const stores = mountLinuxStores()
  // a device that reached nobody for a few minutes says why, once
  const reach = mountReach()
  // a device waiting to be added, a PIN reset to approve: cards at the top
  const asks = mountAskCards({ onReveal: () => setCollapsed(false) })
  // after the first run, save your 24 words, Lock Capy, Add a device: one quiet card at a time, in
  // the same slot, after the others
  const nudges = mountNudges({ others: [updates.card, stores.card, reach.card, asks.element] })
  const me = h('div', { class: 'side__me' })

  const full = h(
    'div',
    { class: 'side' },
    h(
      'div',
      { class: 'side__top' },
      // the mark and the Beta tag, no wordmark: named as one for screen readers
      h(
        'span',
        { class: 'lockup', role: 'img', 'aria-label': 'Capy ' + t('Beta') },
        logo(),
        h('span', { class: 'lockup__beta' }, t('Beta'))
      ),
      updates.chip,
      privacyButton,
      collapse
    ),
    asks.element,
    h(
      'label',
      { class: 'input input--search side__search' },
      searchGlass,
      search,
      h('kbd', { class: 'kbd side__kbd', 'aria-hidden': 'true' }, isMac ? '⌘K' : 'Ctrl K')
    ),
    upcoming,
    h('div', { class: 'side__heading' }, h('span', {}, t('ROOMS')), newRoom),
    h('nav', { class: 'side__nav', 'aria-label': t('Your rooms') }, list, emptyNote),
    updates.card,
    stores.card,
    reach.card,
    nudges.card,
    updates.live,
    asks.live,
    status,
    h('div', { class: 'call-dock', id: 'call-dock', hidden: true }),
    me
  )

  const expand = iconButton('expandSidebar', t('Expand sidebar'), {
    class: 'btn btn--icon btn--quiet rail__btn'
  })
  const railPrivacy = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--quiet rail__btn rail__privacy',
      'aria-label': t('Privacy screen'),
      title: t('Privacy screen'),
      dataset: { privacy: 'toggle' }
    },
    icon('eye')
  )
  const railSearch = iconButton('search', t('Search rooms'), {
    class: 'btn btn--icon btn--quiet rail__btn rail__search'
  })
  const railNew = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon side__new rail__new',
      'aria-label': t('New room'),
      title: t('New room')
    },
    icon('plus')
  )
  const railUpcoming = iconButton('calendar', t('Upcoming'), {
    class: 'btn btn--icon btn--quiet rail__btn rail__upcoming'
  })
  const railRooms = h('ul', { class: 'rail__rooms', role: 'list' })
  const railMe = h('button', { type: 'button', class: 'rail__me', 'aria-label': t('Settings') })
  const rail = h(
    'div',
    { class: 'rail' },
    logo(),
    asks.rail,
    expand,
    railPrivacy,
    railSearch,
    railUpcoming,
    h('hr', { class: 'rail__rule' }),
    railNew,
    h('nav', { class: 'rail__nav', 'aria-label': t('Your rooms') }, railRooms),
    h('div', { class: 'rail__call', id: 'call-dock-rail', hidden: true }),
    updates.rail,
    railMe
  )

  root.replaceChildren(full, rail)
  ui = {
    search,
    list,
    emptyNote,
    status,
    me,
    newRoom,
    rail,
    railRooms,
    railMe,
    railSearch,
    railNew,
    upcoming,
    upcomingCount,
    railUpcoming,
    privacyButton,
    railPrivacy
  }

  for (const button of [upcoming, railUpcoming]) {
    button.addEventListener('click', () => events.emit('open-upcoming', {}))
  }
  // your status, and the picker the menu bar opens
  events.on('open-status', () => openStatus())
  events.on('set-status', ({ status: value, until }) => myStatus.pick(value, until))
  myStatus.onChange(() => renderMe())
  onUpcoming(() => renderUpcoming())
  router.onPane(() => renderSidebar())
  setInterval(() => renderUpcoming(), 30 * 1000)
  // "now" becomes the time, today's times become Yesterday…, while the window shows them
  setInterval(() => {
    if (document.visibilityState === 'visible') renderTimes()
  }, TICK_MS)
  events.on('secure-clock', () => renderTimes())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') renderTimes()
  })
  for (const rooms of [list, railRooms]) {
    rooms.addEventListener('pointermove', () => {
      aimedAt = Date.now()
    })
    rooms.addEventListener('pointerleave', () => {
      aimedAt = 0
      if (catchUp) renderSidebar()
    })
  }
  collapse.addEventListener('click', () => setCollapsed(true))
  expand.addEventListener('click', () => setCollapsed(false))
  for (const button of [privacyButton, railPrivacy]) {
    button.addEventListener('click', () => privacy.toggle())
  }
  privacy.onChange(() => renderPrivacy())
  renderPrivacy()
  railSearch.addEventListener('click', () => focusSearch())
  railMe.addEventListener('click', () => events.emit('open-settings', {}))
  newRoom.addEventListener('click', () => api.newRoom(newRoom))
  railNew.addEventListener('click', () => api.newRoom(railNew))

  search.addEventListener('input', () => {
    query = search.value.trim().toLowerCase()
    renderSidebar()
  })
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      search.value = ''
      query = ''
      renderSidebar()
      search.blur()
    }
    if (event.key === 'Enter') {
      const first = matchingRooms()[0]
      if (first) {
        api.openRoom(first)
        search.value = ''
        query = ''
        renderSidebar()
      }
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      ui.list.querySelector('.room-row')?.focus()
    }
  })
  list.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const rows = [...list.querySelectorAll('.room-row')]
    const at = rows.indexOf(document.activeElement)
    if (at === -1) return
    event.preventDefault()
    const next = at + (event.key === 'ArrowDown' ? 1 : -1)
    if (next < 0) search.focus()
    else rows[Math.min(rows.length - 1, next)].focus()
  })

  settings.onChange('mutedRooms', () => renderSidebar())
  // A pin is a move you asked for: it happens now, wherever the pointer is
  settings.onChange('pinnedRooms', () => {
    aimedAt = 0
    renderSidebar()
  })

  applyCollapsed(!!settings.get('sidebarCollapsed'))
  renderSidebar()
}

// Every room in the sidebar's order, or in the order on screen while the pointer is aiming at
// one (a room new since then goes where it would anyway: after the pinned ones, or among them)
function orderedRooms() {
  const rooms = roomOrder(listedRooms())
  const wait = aimedAt + AIM_MS - Date.now()
  if (wait <= 0 || shownOrder.length === 0) return rooms
  clearTimeout(catchUp)
  catchUp = setTimeout(() => renderSidebar(), wait)
  const place = new Map(shownOrder.map((id, i) => [id, i]))
  const pinned = rooms.filter((room) => isPinnedRoom(room) && place.has(room.id)).length
  const at = (room) => place.get(room.id) ?? (isPinnedRoom(room) ? -1 : pinned - 0.5)
  return rooms.sort((a, b) => at(a) - at(b))
}

function matchingRooms(rooms = orderedRooms()) {
  if (!query) return rooms
  return rooms.filter(
    (room) =>
      room.name.toLowerCase().includes(query) ||
      [...room.members.values()].some((member) => member.name?.toLowerCase().includes(query))
  )
}
// The Upcoming entry: on while it's the pane, "Now" while a meeting is on, else how many
// are left today
function renderUpcoming() {
  if (!ui) return
  const here = router.currentPane() === 'upcoming'
  const now = Date.now()
  const items = listOf(upcomingItems()).filter((item) => item && !item.cancelled && item.end > now)
  const on = items.some((item) => joinable(item, now))
  const today = items.filter(
    (item) => new Date(item.start).toDateString() === new Date(now).toDateString()
  )
  for (const button of [ui.upcoming, ui.railUpcoming]) {
    button.classList.toggle('is-active', here)
    button.classList.toggle('is-on', on)
    button.setAttribute('aria-current', here ? 'page' : 'false')
  }
  ui.upcomingCount.textContent = on ? t('Now') : today.length ? String(today.length) : ''
  ui.upcomingCount.classList.toggle('is-on', on)
  ui.upcoming.setAttribute(
    'aria-label',
    on
      ? t('Upcoming, a meeting is on')
      : today.length
        ? t('Upcoming, {count} today', { count: today.length })
        : t('Upcoming')
  )
}
function renderTimes() {
  if (!ui) return
  const now = Date.now()
  for (const element of ui.list.querySelectorAll('time.room-row__time')) {
    const label = shortWhen(Date.parse(element.dateTime), now)
    if (element.textContent !== label) element.textContent = label
  }
  // a secure room's clock, written again as it counts down
  for (const element of ui.list.querySelectorAll('.room-row__erase')) {
    const room = allRooms.get(element.dataset.erase)
    if (!room?.secure) continue
    const clock = eraseClock(room.secure, listOf(room.call).length > 0, now)
    const time = element.querySelector('time')
    if (time && time.textContent !== clock.text) time.textContent = clock.text
    element.classList.toggle('is-soon', clock.soon)
  }
}
// A room list that can't be drawn this time keeps what it showed, and says so in the error log
export function renderSidebar() {
  try {
    drawSidebar()
  } catch (err) {
    report(err)
  }
}

function drawSidebar() {
  if (!ui) return
  clearTimeout(catchUp)
  catchUp = null
  const all = orderedRooms()
  shownOrder = all.map((room) => room.id)
  const rooms = matchingRooms(all)
  drawRooms(ui, rooms, all, api)
  renderFlash()

  const total = listedRooms().length
  ui.emptyNote.hidden = rooms.length > 0 || (total === 0 && !query) || chat.joining !== null
  ui.emptyNote.textContent = t('No room matches “{query}”.', { query })

  const peers = peersOnline()
  ui.status.className = peers > 0 ? 'side__status side__status--on' : 'side__status'
  // People of your rooms online now, never "Connected", which Settings → Network says of the
  // network
  ui.status.textContent = onlineText(peers)

  attempt(renderUpcoming) // the Upcoming entry and your own row draw on their own
  attempt(renderMe)
}

// Lights a row for a moment and brings it into view: a room's (by id), or 'pending', the join a
// dialog just tucked into the list
export function flashRow(key) {
  flash = { key, at: Date.now() }
  renderSidebar() // new rows: one lit again starts over
  for (const element of flashing()) element.scrollIntoView({ block: 'nearest' })
}

function flashing() {
  if (!ui || !flash) return []
  const selector =
    flash.key === 'pending' ? '[data-pending]' : `[data-room="${window.CSS.escape(flash.key)}"]`
  return [...ui.list.querySelectorAll(selector), ...ui.railRooms.querySelectorAll(selector)]
}

// The rows are drawn again often (typing, presence): a flash goes on where it was
function renderFlash() {
  const elapsed = flash ? Date.now() - flash.at : Infinity
  if (elapsed >= FLASH_MS) {
    flash = null
    return
  }
  for (const element of flashing()) {
    element.classList.add('is-flashing')
    element.style.setProperty('--flash-delay', -elapsed + 'ms')
  }
}

function renderMe() {
  const me = getMe()
  if (!me) {
    ui.me.replaceChildren()
    ui.railMe.replaceChildren()
    return
  }
  const version = bridge.pkg?.().version
  const settingsButton = iconButton('settings', t('Settings'), {
    class: 'btn btn--icon btn--quiet side__me-btn'
  })
  settingsButton.addEventListener('click', () => events.emit('open-settings', {}))
  // Your status: the dot on your avatar and the picker it opens; the same chip is at the bottom
  // of Settings (status.js draws it for both)
  const state = myStatus.current()
  ui.me.replaceChildren(meStatusButton(me, { version }), settingsButton)
  ui.railMe.replaceChildren(
    personAvatar({
      key: me.key,
      name: me.name,
      look: me.look,
      size: 40,
      online: true,
      status: state.now,
      zoom: true
    })
  )
  ui.settingsButton = settingsButton
  applyTourTargets()
}

// The eye button: an eye while the screen is off, a crossed eye while it's on
function renderPrivacy() {
  if (!ui) return
  const on = privacy.on()
  for (const button of [ui.privacyButton, ui.railPrivacy]) {
    button.replaceChildren(icon(on ? 'eyeOff' : 'eye'))
    button.setAttribute('aria-pressed', String(on))
    button.classList.toggle('is-on', on)
  }
}

export function focusSearch() {
  if (root.classList.contains('side-host--collapsed')) setCollapsed(false)
  ui.search.focus()
  ui.search.select()
}

// The call screen collapses the sidebar without changing the saved choice
export function setCollapsed(collapsed, { persist = true } = {}) {
  if (persist) settings.set('sidebarCollapsed', collapsed)
  applyCollapsed(collapsed)
}

export function restoreCollapsed() {
  applyCollapsed(!!settings.get('sidebarCollapsed'))
}

function applyCollapsed(collapsed) {
  root.classList.toggle('side-host--collapsed', collapsed)
  applyTourTargets()
}

// The guided tour points at whichever of the two layouts is on screen
function applyTourTargets() {
  if (!ui) return
  const collapsed = root.classList.contains('side-host--collapsed')
  const targets = {
    search: collapsed ? ui.railSearch : ui.search.closest('label'),
    'new-room': collapsed ? ui.railNew : ui.newRoom,
    rooms: collapsed ? ui.railRooms : ui.list.closest('nav'),
    settings: collapsed ? ui.railMe : ui.settingsButton
  }
  for (const element of root.querySelectorAll('[data-tour]')) element.removeAttribute('data-tour')
  for (const [name, element] of Object.entries(targets)) {
    if (element) element.dataset.tour = name
  }
}

// People of your rooms connected to this device and showing online, other than you: someone hidden,
// or connected only to others, isn't counted, so it never says nobody is online
function onlineText(count) {
  if (count === 0) return t('Nobody else connected')
  return count === 1 ? t('1 person connected') : t('{count} people connected', { count })
}
