// The room's header: avatar, name, members and how many are online, then search & ask, the Call pill, the Room menu, members, and Copy invite.
// The Call pill is the header's one primary: a click starts the room's call (voice), its caret starts it with the camera or schedules a meeting. While the room has a call the same pill turns green and says Join call (or Back to call, if you're in it), with how many are in it; every label it can show keeps the width of the longest, so nothing moves when a call starts. Both open the lobby first (views/call/lobby.js).
// The Room menu holds the room's records, each a side panel: Tasks (its count of yours open on the button), Decisions, Meetings, Files and, for its owner and admins, Reports (with how many on its row). Search, the Room menu and Members each open a panel at the side, one at a time, and the button of the one open is lit.
// Fitting: the header never overflows. From a width on, in one fixed order (LEAVES), the chip drops its title, Search goes into the Room menu, the Call pill drops its words and its caret (whose rows go into the Room menu), then Members; Copy invite keeps its label. The tier is worked out from what the header holds at its width, so it only changes when the window crosses a width and never flaps around it.
// Copy invite confirms on the button itself, instead of a toast; its chevron opens a small menu with the invite, its capy:// link and "Show QR code" (the last two not for a secure room).
import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { t } from '../../i18n.js'
import { fitLabel } from '../../ui/fit.js'
import { showInviteQr } from '../../ui/trust.js'
import { inviteLink } from '../../invite.js'
import { h, iconButton, personAvatar } from './dom.js'
import { showMenu } from './popups.js'
import { roomLook, onlineMembers, presentMembers, runsRoom } from './state.js'
import { renderChip } from '../schedule/chip.js'
import { onChange as onUpcoming } from '../schedule/state.js'
import { secureBadge, someoneElseOnline, startAloneNote, eraseClock, eraseRule } from './secure.js'
import { fullOf, fullText, unlinkedIn } from '../call/limit.js'
import * as bus from '../../bus.js'
import { attempt, listOf, report, safely, textOf } from '../../safe.js'
import { reportCount } from './reports.js'
import { asksIn, myAsk, joinMode, againLabel } from '../call/asks.js'

let ui = null
let room = null
let copiedTimer = null
let openTasks = 0
let panelNow = null
let againTimer = null // the pill's countdown, while the minute after a denial runs

// The Room menu's rows: the room's records always, and the buttons that go into it as the
// header narrows, at their tier (the buttons of a lower tier are in it at every tier above). A
// row with a tier of 0 has no button of its own
const LEAVES = [
  { key: 'search', tier: 2, icon: 'search', label: () => t('Search and ask'), panel: 'ask' },
  // the Call pill's caret goes at tier 3, and what it held comes here
  { key: 'video', tier: 3, icon: 'video', label: () => t('Start video call'), can: 'canVideo' },
  {
    key: 'schedule',
    tier: 3,
    icon: 'calendarPlus',
    label: () => t('Schedule a meeting'),
    can: 'canSchedule'
  },
  { key: 'tasks', tier: 0, icon: 'tasks', label: () => t('Tasks'), panel: 'tasks' },
  { key: 'decisions', tier: 0, icon: 'flag', label: () => t('Decisions'), panel: 'decisions' },
  { key: 'meetings', tier: 0, icon: 'insights', label: () => t('Meetings'), panel: 'meetings' },
  // the room's Files, a record as these are (a secure room keeps none)
  {
    key: 'files',
    tier: 0,
    icon: 'folder',
    label: () => t('Files'),
    panel: 'files',
    can: 'canFiles'
  },
  // what people reported to the room's owner and admins, for them alone
  {
    key: 'reports',
    tier: 0,
    icon: 'alert',
    label: () => t('Reports'),
    panel: 'reports',
    can: 'canReports'
  },
  { key: 'members', tier: 4, icon: 'users', label: () => t('Members'), panel: 'members' }
]
// Tier 1 moves no button: the next meeting's chip drops its title and keeps the time and Join;
// at tier 3 the Call pill keeps its icon and count and drops its words and its caret (the
// camera and Schedule go into the Room menu); tier 5, the narrowest, takes
// the chip out so the room keeps its name (the meeting is still in Upcoming and in the messages)
const LAST_TIER = 5
// The room's name keeps at least this much before another button goes into the Room menu
const TITLE_MIN = 96

// callbacks: { togglePanel(name), copyInvite(room) -> Promise<boolean> }, name 'ask', 'tasks',
// 'decisions', 'meetings', 'files', 'reports' or 'members'
export function mountHeader(element, callbacks) {
  const badge = h('span', { class: 'chat-header__avatar' })
  const name = h('h1', { class: 'chat-header__name' })
  const meta = h('p', { class: 'chat-header__meta' })

  const search = iconButton('search', t('Search and ask'), {
    class: 'btn btn--icon',
    'aria-pressed': 'false'
  })
  // The Call pill: Call, Join call or Back to call, as wide as the longest of them, the count of who's in the call on its corner, and its caret for the other ways to start one
  // Waiting… while your ask waits, and Join call · 1 waiting for an owner or an admin
  const callLabel = fitLabel([
    t('Call'),
    t('Join call'),
    t('Back to call'),
    t('Waiting…'),
    t('Ask to join')
  ])
  callLabel.element.classList.add('call-pill__label')
  const joinCount = h('span', {
    class: 'btn__badge call-pill__count join-call__count mono',
    hidden: true
  })
  // a split button of the standard, both halves the same variant (primary, join while a call is on); call-pill and its __main / __more stay as hooks (fitting, the tests)
  const call = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--primary call-pill__main chat-header__call',
      'aria-label': t('Start voice call'),
      title: t('Start voice call')
    },
    icon('phone'),
    callLabel.element,
    joinCount
  )
  const callMore = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--primary btn-split__caret call-pill__more',
      'aria-label': t('More ways to call'),
      'aria-haspopup': 'menu',
      title: t('More ways to call')
    },
    icon('chevronDown')
  )
  // Why the pill waits, for screen readers (aria-describedby); empty unless it does
  const callWhy = h('span', { class: 'visually-hidden', id: 'call-pill-why' })
  const pill = h('div', { class: 'btn-split call-pill' }, call, callMore, callWhy)
  const members = iconButton('users', t('Members'), {
    class: 'btn btn--icon',
    'aria-pressed': 'false'
  })
  const more = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon chat-header__room',
      'aria-label': t('Tasks, decisions and meetings'),
      'aria-haspopup': 'menu',
      title: t('Tasks, decisions and meetings'),
      hidden: true
    },
    icon('layers')
  )
  const moreCount = h('span', { class: 'btn__badge mono', hidden: true })
  more.append(moreCount)
  // The room's next meeting (views/schedule/chip.js)
  const chip = h('div', { class: 'meeting-chip', hidden: true })
  // A secure room can be erased now: by its owner for everyone, or from this device. Its owner's says so in words ("Erase now"), the others' is the icon
  const erase = iconButton('trash', t('Erase this room'), {
    class: 'btn btn--icon',
    'aria-haspopup': 'menu',
    hidden: true
  })
  const eraseLabel = h('span', { class: 'chat-header__erase-label', hidden: true }, t('Erase now'))
  erase.append(eraseLabel)
  // when it is erased, the room's true clock of it, last on the line so nothing after it moves
  const clockText = h('time', { class: 'chat-header__clock' })
  const clock = h(
    'span',
    { class: 'chat-header__erase-at', hidden: true },
    h('span', { 'aria-hidden': 'true' }, ' · '),
    clockText
  )

  // "Copy invite" says "Copied" for a moment: the label keeps the width of its longest variant, so the header doesn't move
  const copyLabel = fitLabel([t('Copy invite'), t('Copied'), t("Couldn't copy")])
  copyLabel.element.classList.add('invite__label')
  const copy = h(
    'button',
    { type: 'button', class: 'btn invite__copy', 'aria-live': 'polite' },
    h('span', { class: 'invite__icons' }, icon('link'), icon('check')),
    copyLabel.element
  )
  const inviteMore = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-split__caret invite__more',
      'aria-label': t('More invite options'),
      'aria-haspopup': 'menu',
      title: t('More invite options')
    },
    icon('chevronDown')
  )
  const invite = h(
    'div',
    { class: 'btn-split invite', dataset: { tour: 'copy-invite' } },
    copy,
    inviteMore
  )

  element.replaceChildren(
    badge,
    h('div', { class: 'chat-header__title' }, name, meta),
    chip,
    h('div', { class: 'chat-header__actions' }, search, pill, more, members, erase, invite)
  )
  ui = {
    badge,
    name,
    meta,
    // the panels with a button of their own; the others open from the Room menu
    panels: { ask: search, members },
    copy,
    copyLabel,
    invite,
    pill,
    call,
    callMore,
    callLabel,
    callWhy,
    joinCount,
    chip,
    erase,
    eraseLabel,
    clock,
    clockText,
    element,
    title: element.querySelector('.chat-header__title'),
    more,
    moreCount,
    inviteMore,
    // the Room menu's rows (LEAVES), in that order, each with its button when it has one
    leaves: LEAVES.map((leave) => ({ ...leave, button: { search, members }[leave.key] || null })),
    // what the room shows at all (renderHeader): a secure room keeps no records
    records: false,
    canSchedule: false,
    canVideo: false,
    waiting: '', // why a secure room's call can't start now: nobody else is here, or ''
    canFiles: false,
    canReports: false,
    tier: 0
  }
  for (const leave of ui.leaves) if (leave.button) leave.button.dataset.more = leave.key
  const refreshChip = safely(() => {
    renderChip(chip, room?.id)
    fitHeader()
  })
  onUpcoming(refreshChip)
  setInterval(refreshChip, 20 * 1000)
  events.on(
    'secure-clock',
    safely(() => drawClock())
  )
  // The header is fitted again whenever its width changes (the window, the sidebar)
  new window.ResizeObserver(safely(() => fitHeader())).observe(element)
  more.addEventListener(
    'click',
    safely(() => {
      if (!room) return
      showMenu(
        more,
        ui.leaves
          .filter((leave) => leaveIsInMore(leave))
          .map((leave) => ({
            label:
              leave.key === 'video' && listOf(room.call).length > 0
                ? t('Join with camera')
                : leave.label(),
            icon: leave.icon,
            on: !!leave.panel && leave.panel === panelNow,
            hint:
              leave.key === 'tasks' && openTasks
                ? String(openTasks)
                : leave.key === 'reports' && reportCount(room.id)
                  ? String(reportCount(room.id))
                  : '',
            className: 'chat-header__room-' + leave.key,
            disabled: leave.key === 'video' ? ui.waiting : '',
            run: () => {
              if (leave.panel) callbacks.togglePanel(leave.panel)
              else if (leave.key === 'video') {
                events.emit('open-call', { roomId: room.id, camera: true })
              } else events.emit('schedule-meeting', { roomId: room.id })
            }
          })),
        { align: 'end' }
      )
    })
  )
  callMore.addEventListener(
    'click',
    safely(() => {
      if (!room) return
      const roomId = room.id
      const live = listOf(room.call).length > 0
      showMenu(
        callMore,
        [
          ui.canVideo && {
            label: live ? t('Join with camera') : t('Start video call'),
            icon: 'video',
            className: 'call-pill__video',
            disabled: ui.waiting,
            run: () => events.emit('open-call', { roomId, camera: true })
          },
          ui.canSchedule && {
            label: t('Schedule a meeting'),
            icon: 'calendarPlus',
            className: 'call-pill__schedule',
            run: () => events.emit('schedule-meeting', { roomId })
          }
        ].filter(Boolean),
        { align: 'end' }
      )
    })
  )
  erase.addEventListener(
    'click',
    safely(() => {
      if (!room?.secure) return
      const people = room.members instanceof Map ? [...room.members.values()] : []
      const owner = people.some((member) => member?.me && member.owner)
      const roomId = room.id
      showMenu(
        erase,
        [
          ...(owner
            ? [
                {
                  label: t('Erase for everyone'),
                  danger: true,
                  run: () => bus.send('erase-room', { roomId, everyone: true })
                }
              ]
            : []),
          {
            label: t('Erase from this device'),
            danger: !owner,
            run: () => bus.send('erase-room', { roomId })
          }
        ],
        { align: 'end' }
      )
    })
  )

  call.addEventListener(
    'click',
    safely(() => {
      if (ui.waiting) return // it says why: nobody else is here
      if (ui.asking || ui.denied) return // your ask waits, or its minute runs
      if (room) events.emit('open-call', { roomId: room.id })
    })
  )
  for (const [panel, button] of Object.entries(ui.panels)) {
    button.addEventListener(
      'click',
      safely(() => callbacks.togglePanel(panel))
    )
  }

  copy.addEventListener(
    'click',
    safely(async () => {
      if (!room) return
      showCopied(await callbacks.copyInvite(room))
    })
  )
  inviteMore.addEventListener(
    'click',
    safely(() => {
      if (!room) return
      showMenu(
        inviteMore,
        [
          {
            label: t('Copy invite'),
            hint:
              typeof room.invite === 'string' && room.invite ? room.invite.slice(0, 10) + '…' : '',
            className: 'invite-menu__copy',
            run: safely(async () => showCopied(await callbacks.copyInvite(room)))
          },
          // capy://join/<invite>, which opens Capy's Join dialog with the invite in it (the person still presses Join); not for a secure room, as its QR code
          !room.secure &&
            inviteLink(room.invite) && {
              label: t('Copy invite link'),
              className: 'invite-menu__link',
              run: safely(async () => showCopied(await copyText(inviteLink(room.invite))))
            },
          // drawn from the worker's encoder, never for a secure room (its invite leaves the screen only as text, and only from its owner)
          !room.secure && {
            label: t('Show QR code'),
            className: 'invite-menu__qr',
            run: () => showInviteQr(room)
          },
          // what whoever it is sent to joins
          room.secure && { note: eraseRule() }
        ].filter(Boolean),
        { align: 'end' }
      )
    })
  )
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function showCopied(ok) {
  clearTimeout(copiedTimer)
  ui.invite.classList.toggle('invite--copied', ok)
  ui.invite.classList.toggle('invite--failed', !ok)
  ui.copyLabel.show(ok ? t('Copied') : t("Couldn't copy"))
  copiedTimer = setTimeout(
    safely(() => {
      ui.invite.classList.remove('invite--copied', 'invite--failed')
      ui.copyLabel.show(t('Copy invite'))
    }),
    1600
  )
}

// A row is in the Room menu when its tier has been reached and the room shows it at all: the
// records only where the room keeps them, a button only when it is on show (the room may hide
// it, and so may the test release's stylesheet, simple.css)
function leaveIsInMore(leave) {
  if (leave.tier > ui.tier) return false
  if (leave.can) return ui[leave.can]
  return leave.button ? leave.present : ui.records
}

function showTier(tier) {
  ui.tier = tier
  ui.element.classList.toggle('chat-header--tight', tier >= 1)
  ui.element.classList.toggle('chat-header--compact', tier >= 3)
  ui.element.classList.toggle('chat-header--tighter', tier >= 5)
  // the Call pill keeps only its icon from the compact tier: an icon button of the standard
  ui.call.classList.toggle('btn--icon', tier >= 3)
  for (const leave of ui.leaves) {
    leave.button?.classList.toggle('is-in-more', leave.tier <= tier)
  }
  paintMore()
}

// The Room button: there when it holds something, lit while a panel of its own is open, and
// with the count of open tasks for you
function paintMore() {
  const held = ui.leaves.filter(leaveIsInMore)
  ui.more.hidden = held.length === 0
  const lit = held.some((leave) => leave.panel && leave.panel === panelNow)
  ui.more.setAttribute('aria-pressed', String(lit))
  const tasksIn = held.some((leave) => leave.key === 'tasks') && openTasks > 0
  ui.moreCount.hidden = !tasksIn
  ui.moreCount.textContent = String(openTasks)
  const label = ui.records ? t('Tasks, decisions and meetings') : t('More')
  ui.more.setAttribute(
    'aria-label',
    tasksIn ? t('{label}, {count} tasks open for you', { label, count: openTasks }) : label
  )
  ui.more.title = label
}

// The first tier at which the header holds: no button past its edge and the room's name with
// room. Worked out from what is in the header now, so it moves only at a width
function fitHeader() {
  if (!ui || !ui.element.clientWidth) return
  for (const leave of ui.leaves) {
    if (!leave.button) continue
    leave.button.classList.remove('is-in-more')
    leave.present = !leave.button.hidden && window.getComputedStyle(leave.button).display !== 'none'
  }
  for (let tier = 0; tier <= LAST_TIER; tier++) {
    showTier(tier)
    const over = ui.element.scrollWidth > ui.element.clientWidth
    // the chip's own time and Join must not be cut or overlap (its title may be an ellipsis)
    const open = ui.chip.querySelector('.meeting-chip__open')
    const clipped =
      !ui.chip.hidden &&
      (ui.chip.scrollWidth > ui.chip.clientWidth || (open && open.scrollWidth > open.clientWidth))
    if (!over && !clipped && ui.title.getBoundingClientRect().width >= TITLE_MIN) return
  }
}

// The room's picture, a button that opens it big: made again only when what it shows changed (another room, its picture, name or colour). The header draws again on every change of the room, and a new button each time took the keyboard's focus from it, and the viewer's way back to it once closed. One made again while focused keeps it
function drawBadge() {
  const name = textOf(room.name, 200)
  const look = attempt(() => roomLook(room), 0)
  const photo = typeof room.photo === 'string' ? room.photo : null
  const key = [textOf(room.id, 200), photo || '', name, look].join('\n')
  if (key === ui.badgeKey && ui.badge.firstChild) return
  const focused = !!document.activeElement && ui.badge.contains(document.activeElement)
  ui.badgeKey = key
  ui.badge.replaceChildren(
    personAvatar({ photo: room.photo, name, look, size: 52, zoom: true, kind: 'room' })
  )
  if (focused) ui.badge.querySelector('.avatar[data-zoom]')?.focus()
}

// The header always shows something: what the room says, or what it could read of it. A room
// whose records can't be read is reported, and the header keeps what it had
export function renderHeader(next) {
  room = next
  try {
    drawHeader()
  } catch (err) {
    report(err)
  }
}

function drawHeader() {
  if (!ui || !room) return
  nameButtons()
  drawBadge()
  ui.name.textContent = textOf(room.name, 200)
  const count = attempt(() => presentMembers(room).length, 0) // not the ones who left
  const online = attempt(() => onlineMembers(room).length, 0)
  const memberLine = [
    count === 0
      ? t('Only you so far')
      : count === 1
        ? t('1 member')
        : t('{count} members', { count }),
    online > 0 ? ' · ' : '',
    online > 0
      ? h('span', { class: 'chat-header__online' }, t('{count} online', { count: online }))
      : ''
  ]
  // A secure room's line ends with its clock, which keeps its place: the members' part shortens first when the header is narrow
  ui.meta.classList.toggle('chat-header__meta--secure', !!room.secure)
  if (room.secure) {
    ui.meta.replaceChildren(
      attempt(() => secureBadge(room.secure), ''),
      ' ',
      h('span', { class: 'chat-header__people' }, ...memberLine),
      ui.clock
    )
  } else ui.meta.replaceChildren(...memberLine)
  drawClock()
  ui.erase.hidden = !room.secure
  const owns =
    !!room.secure &&
    [...(room.members instanceof Map ? room.members.values() : [])].some(
      (member) => member?.me && member.owner
    )
  ui.erase.className = owns ? 'btn btn--danger chat-header__erase' : 'btn btn--icon'
  ui.eraseLabel.hidden = !owns
  ui.erase.setAttribute('aria-label', owns ? t('Erase now') : t('Erase this room'))
  ui.erase.title = owns ? t('Erase now') : t('Erase this room')
  // A secure room keeps nothing past its call: no meetings, tasks, decisions or AI over it, and one whose owner removed you is read-only: no calls, meetings or tasks
  ui.records = !room.secure && !room.banned
  ui.canSchedule = !room.secure && !room.banned
  ui.canVideo = !room.banned
  ui.canFiles = !room.secure // Files (the worker refuses them in a secure room too)
  // the reports, for the room's owner and its admins (only their devices open one)
  ui.canReports = ui.records && runsRoom(room)
  ui.panels.ask.hidden = !!room.secure
  // a secure room's is only its owner's to share; one whose owner removed you, nobody's
  ui.invite.hidden = !room.invite || room.banned
  // a secure room's invite menu has no QR code (the test release's simple.css keeps only that)
  ui.invite.classList.toggle('invite--secure', !!room.secure)
  const people = listOf(room.call)
  // who in the call has no link to this device counts too (call/limit.js)
  const inCall = people.length > 0 ? people.length + unlinkedIn(room.id) : 0
  const here = people.some((person) => person?.me)
  ui.pill.hidden = !!room.banned
  ui.call.classList.toggle('join-call', inCall > 0)
  ui.call.classList.toggle('is-here', here)
  // green on both halves while the room has a call, to join or to go back to
  ui.call.classList.toggle('btn--join', inCall > 0)
  ui.call.classList.toggle('btn--primary', inCall === 0)
  ui.callMore.classList.toggle('btn--join', inCall > 0)
  ui.callMore.classList.toggle('btn--primary', inCall === 0)
  ui.pill.classList.toggle('is-live', inCall > 0)
  ui.pill.classList.toggle('is-here', here)
  // your ask waits (green, as Join call, and off); an owner or an admin sees who waits
  ui.asking = !here && !!myAsk(room.id)?.asking
  const asking = runsRoom(room) && !here ? asksIn(room.id).length : 0
  // while the room's Ask to join holds you, its Join asks (Ask to join, to the lobby's ask), and in
  // the minute after a denial it counts down, off
  const join = !here && inCall > 0 && !ui.asking ? joinMode(room.id) : { mode: 'join' }
  ui.denied = join.mode === 'denied'
  clearInterval(againTimer)
  ui.callLabel.show(
    ui.asking
      ? t('Waiting…')
      : inCall === 0
        ? t('Call')
        : here
          ? t('Back to call')
          : ui.denied
            ? againLabel(room.id)
            : join.mode === 'ask'
              ? t('Ask to join')
              : asking > 0
                ? t('Join call · {count} waiting', { count: asking })
                : t('Join call')
  )
  if (ui.denied) {
    const shown = room
    againTimer = setInterval(() => {
      if (room !== shown) return clearInterval(againTimer)
      const label = againLabel(shown.id)
      if (label) ui.callLabel.show(label)
      else renderHeader(shown) // the minute is over: Ask to join again
    }, 1000)
  }
  if (ui.asking) {
    ui.call.classList.add('btn--join')
    ui.call.classList.remove('btn--primary')
  }
  ui.joinCount.hidden = inCall === 0
  // a full call's Join is off, and says why (the click says it again)
  const full = fullOf(room.id, room.call)
  ui.joinCount.textContent = full ? `${full.count}/${full.limit}` : String(inCall)
  ui.call.classList.toggle('is-full', !!full)
  ui.pill.classList.toggle('is-full', !!full)
  const callAria = full
    ? fullText(full)
    : inCall === 0
      ? t('Start voice call')
      : here
        ? t('Back to the call, {count} in it', { count: inCall })
        : ui.denied
          ? t('You can ask again in {seconds} s', { seconds: join.left })
          : join.mode === 'ask'
            ? t('Ask to join')
            : t('Join the call, {count} in it', { count: inCall })
  // A secure room is erased when its call ends, so its call isn't started alone: the pill waits for someone else of the room to be online (starting one already running is allowed)
  const members = room.members instanceof Map ? room.members : new Map()
  ui.waiting =
    room.secure && inCall === 0 && !someoneElseOnline(members.values()) ? startAloneNote() : ''
  ui.call.setAttribute('aria-label', callAria)
  ui.call.title = ui.waiting || callAria
  // off while it waits for someone, is full or your ask waits
  if (ui.waiting || full || ui.asking || ui.denied) ui.call.setAttribute('aria-disabled', 'true')
  else ui.call.removeAttribute('aria-disabled')
  // a split whose main is off is off on both halves; the caret still opens its menu, where the camera's row says why (a full call's caret stays on: Schedule a meeting still is)
  if (ui.waiting) ui.callMore.setAttribute('aria-disabled', 'true')
  else ui.callMore.removeAttribute('aria-disabled')
  if (ui.waiting) ui.call.setAttribute('aria-describedby', 'call-pill-why')
  else ui.call.removeAttribute('aria-describedby')
  ui.callWhy.textContent = ui.waiting
  ui.pill.classList.toggle('is-waiting', !!ui.waiting)
  renderChip(ui.chip, room.id)
  openTasks = listOf(room.tasks).filter(
    (task) => task && !task.done && members.get(task.owner)?.me
  ).length
  fitHeader()
}

// The names of the buttons that keep one, written from their own words each time the header draws: a page switched in place keeps labels written from the old language's words, and words two of the app's texts share ("Buscar e perguntar" is both "Search and ask" and Search & ask's panel title) can come back as the other one, so the header names its buttons itself
function nameButtons() {
  const name = (button, label) => {
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label)
    if (button.title !== label) button.title = label
  }
  name(ui.panels.ask, t('Search and ask'))
  name(ui.panels.members, t('Members'))
  name(ui.callMore, t('More ways to call'))
  name(ui.inviteMore, t('More invite options'))
}

// A secure room's clock: written again every few seconds, the text only when it changed
function drawClock() {
  if (!ui) return
  const clock = room?.secure ? eraseClock(room.secure, listOf(room.call).length > 0) : null
  ui.clock.hidden = !clock?.text
  if (!clock?.text) return
  if (ui.clockText.textContent !== clock.text) ui.clockText.textContent = clock.text
  ui.clock.title = clock.title
  ui.clock.classList.toggle('is-soon', clock.soon)
  if (clock.at) ui.clockText.setAttribute('datetime', new Date(clock.at).toISOString())
}

// Which side panel is open: 'ask', 'tasks', 'decisions', 'meetings', 'members' or null
export function setPanelOpen(open) {
  for (const [panel, button] of Object.entries(ui?.panels || {})) {
    button.setAttribute('aria-pressed', String(open === panel))
  }
  panelNow = open
  if (ui) paintMore()
}
