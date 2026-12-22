import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { t, lang, isolate } from '../../i18n.js'
import { fitLabel } from '../../ui/fit.js'
import { showInviteQr, onContacts } from '../../ui/trust.js'
import { inviteLink } from '../../invite.js'
import { h, iconButton, personAvatar } from './dom.js'
import { showMenu } from './popups.js'
import { roomFace, onlineMembers, presentMembers, runsRoom } from './state.js'
import { renderChip } from '../schedule/chip.js'
import { onChange as onUpcoming } from '../schedule/state.js'
import { secureBadge, someoneElseOnline, startAloneNote, eraseClock, eraseRule } from './secure.js'
import { fullOf, fullText, unlinkedIn, isHuddle } from '../call/limit.js'
import { renderHuddle } from './huddle.js'
import * as bus from '../../bus.js'
import { attempt, listOf, report, safely, textOf } from '../../safe.js'
import { reportCount } from './reports.js'
import { asksIn, myAsk, joinMode, againLabel } from '../call/asks.js'
import { groupOf, hasGroups, isPlaced, onGroups, sharedOf } from '../../groups.js'
import { initialOf } from '../../ui/avatar.js'

let ui = null
let room = null
let copiedTimer = null
let openTasks = 0
let panelNow = null
let againTimer = null

const LEAVES = [
  { key: 'search', tier: 2, icon: 'search', label: () => t('Search and ask'), panel: 'ask' },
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
  {
    key: 'files',
    tier: 0,
    icon: 'folder',
    label: () => t('Files'),
    panel: 'files',
    can: 'canFiles'
  },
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
const LAST_TIER = 5
const TITLE_MIN = 96

export function mountHeader(element, callbacks) {
  const badge = h('span', { class: 'chat-header__avatar' })
  const name = h('h1', { class: 'chat-header__name' })
  const meta = h('p', { class: 'chat-header__meta' })

  const search = iconButton('search', t('Search and ask'), {
    class: 'btn btn--icon',
    'aria-pressed': 'false'
  })
  const callLabel = fitLabel([
    t('Call'),
    t('Join call'),
    t('Join huddle'),
    t('Back to call'),
    t('Waiting…'),
    t('Ask to join')
  ])
  callLabel.element.classList.add('call-pill__label')
  const joinCount = h('span', {
    class: 'btn__badge call-pill__count join-call__count mono',
    hidden: true
  })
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
  const chip = h('div', { class: 'meeting-chip', hidden: true })
  const erase = iconButton('trash', t('Erase this room'), {
    class: 'btn btn--icon',
    'aria-haspopup': 'menu',
    hidden: true
  })
  const eraseLabel = h('span', { class: 'chat-header__erase-label', hidden: true }, t('Erase now'))
  erase.append(eraseLabel)
  const clockText = h('time', { class: 'chat-header__clock' })
  const clock = h(
    'span',
    { class: 'chat-header__erase-at', hidden: true },
    h('span', { 'aria-hidden': 'true' }, ' · '),
    clockText
  )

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
    leaves: LEAVES.map((leave) => ({ ...leave, button: { search, members }[leave.key] || null })),
    records: false,
    canSchedule: false,
    canVideo: false,
    waiting: '',
    huddle: false,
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
  onGroups(() => room && renderHeader(room))
  onContacts(() => room?.direct && renderHeader(room))
  setInterval(refreshChip, 20 * 1000)
  events.on(
    'secure-clock',
    safely(() => drawClock())
  )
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
          !live && {
            label: t('Start a huddle'),
            icon: 'headphones',
            className: 'call-pill__huddle',
            disabled: ui.waiting,
            run: () => events.emit('open-call', { roomId, huddle: true })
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
      if (ui.waiting) return
      if (ui.asking || ui.denied) return
      if (room) events.emit('open-call', { roomId: room.id, huddle: ui.huddle })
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
      const name = textOf(sharedOf(room.id)?.host, 100) || groupOf(room.id)?.name
      showMenu(
        inviteMore,
        [
          name && { note: t('An invite to a room of {name}', { name }) },
          {
            label: t('Copy invite'),
            hint:
              typeof room.invite === 'string' && room.invite ? room.invite.slice(0, 10) + '…' : '',
            className: 'invite-menu__copy',
            run: safely(async () => showCopied(await callbacks.copyInvite(room)))
          },
          !room.secure &&
            inviteLink(room.invite) && {
              label: t('Copy invite link'),
              className: 'invite-menu__link',
              run: safely(async () => showCopied(await copyText(inviteLink(room.invite))))
            },
          // no QR for a secure room: its invite leaves the screen only as text, and only from its owner
          !room.secure && {
            label: t('Show QR code'),
            className: 'invite-menu__qr',
            run: () => showInviteQr(room)
          },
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
  ui.call.classList.toggle('btn--icon', tier >= 3)
  for (const leave of ui.leaves) {
    leave.button?.classList.toggle('is-in-more', leave.tier <= tier)
  }
  paintMore()
}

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
    const open = ui.chip.querySelector('.meeting-chip__open')
    const clipped =
      !ui.chip.hidden &&
      (ui.chip.scrollWidth > ui.chip.clientWidth || (open && open.scrollWidth > open.clientWidth))
    if (!over && !clipped && ui.title.getBoundingClientRect().width >= TITLE_MIN) return
  }
}

function drawBadge() {
  const face = roomFace(room)
  const name = textOf(face.name, 200)
  const photo = typeof face.photo === 'string' ? face.photo : null
  const key = [textOf(room.id, 200), face.key || '', photo || '', name, face.look].join('\n')
  if (key === ui.badgeKey && ui.badge.firstChild) return
  const focused = !!document.activeElement && ui.badge.contains(document.activeElement)
  ui.badgeKey = key
  ui.badge.replaceChildren(
    personAvatar({
      ...face,
      name,
      size: 52,
      zoom: true,
      kind: face.key ? undefined : 'room'
    })
  )
  if (focused) ui.badge.querySelector('.avatar[data-zoom]')?.focus()
}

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
  ui.name.textContent = textOf(roomFace(room).name, 200)
  const count = attempt(() => presentMembers(room).length, 0)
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
  ui.meta.classList.toggle('chat-header__meta--secure', !!room.secure)
  const owner = ownerTag(room)
  if (room.secure) {
    ui.meta.replaceChildren(
      owner,
      attempt(() => secureBadge(room.secure), ''),
      ' ',
      h('span', { class: 'chat-header__people' }, ...memberLine),
      ui.clock
    )
  } else ui.meta.replaceChildren(owner, ...memberLine)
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
  ui.records = !room.secure && !room.banned
  ui.canSchedule = !room.secure && !room.banned
  ui.canVideo = !room.banned
  ui.canFiles = !room.secure
  ui.canReports = ui.records && runsRoom(room)
  ui.panels.ask.hidden = !!room.secure
  ui.invite.hidden = !room.invite || room.banned
  ui.invite.classList.toggle('invite--secure', !!room.secure)
  const people = listOf(room.call)
  const inCall = people.length > 0 ? people.length + unlinkedIn(room.id) : 0
  const here = people.some((person) => person?.me)
  ui.huddle = !here && isHuddle(people)
  const callIcon = isHuddle(people) ? 'headphones' : 'phone'
  if (ui.call.dataset.icon !== callIcon) {
    ui.call.firstElementChild.replaceWith(icon(callIcon))
    ui.call.dataset.icon = callIcon
  }
  ui.pill.hidden = !!room.banned
  ui.call.classList.toggle('join-call', inCall > 0)
  ui.call.classList.toggle('is-here', here)
  ui.call.classList.toggle('btn--join', inCall > 0)
  ui.call.classList.toggle('btn--primary', inCall === 0)
  ui.callMore.classList.toggle('btn--join', inCall > 0)
  ui.callMore.classList.toggle('btn--primary', inCall === 0)
  ui.pill.classList.toggle('is-live', inCall > 0)
  ui.pill.classList.toggle('is-here', here)
  ui.asking = !here && !!myAsk(room.id)?.asking
  const asking = runsRoom(room) && !here ? asksIn(room.id).length : 0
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
                ? ui.huddle
                  ? t('Join huddle · {count} waiting', { count: asking })
                  : t('Join call · {count} waiting', { count: asking })
                : ui.huddle
                  ? t('Join huddle')
                  : t('Join call')
  )
  if (ui.denied) {
    const shown = room
    againTimer = setInterval(() => {
      if (room !== shown) return clearInterval(againTimer)
      const label = againLabel(shown.id)
      if (label) ui.callLabel.show(label)
      else renderHeader(shown)
    }, 1000)
  }
  if (ui.asking) {
    ui.call.classList.add('btn--join')
    ui.call.classList.remove('btn--primary')
  }
  ui.joinCount.hidden = inCall === 0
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
            : ui.huddle
              ? t('Join the huddle, {count} in it', { count: inCall })
              : t('Join the call, {count} in it', { count: inCall })
  const members = room.members instanceof Map ? room.members : new Map()
  ui.waiting =
    room.secure && inCall === 0 && !someoneElseOnline(members.values()) ? startAloneNote() : ''
  ui.call.setAttribute('aria-label', callAria)
  ui.call.title = ui.waiting || callAria
  if (ui.waiting || full || ui.asking || ui.denied) ui.call.setAttribute('aria-disabled', 'true')
  else ui.call.removeAttribute('aria-disabled')
  if (ui.waiting) ui.callMore.setAttribute('aria-disabled', 'true')
  else ui.callMore.removeAttribute('aria-disabled')
  if (ui.waiting) ui.call.setAttribute('aria-describedby', 'call-pill-why')
  else ui.call.removeAttribute('aria-describedby')
  ui.callWhy.textContent = ui.waiting
  ui.pill.classList.toggle('is-waiting', !!ui.waiting)
  renderChip(ui.chip, room.id)
  renderHuddle(room)
  openTasks = listOf(room.tasks).filter(
    (task) => task && !task.done && members.get(task.owner)?.me
  ).length
  fitHeader()
}

// a room the extension hasn't looked up yet gets no tag rather than a wrong Personal one
function ownerTag(room) {
  const group = groupOf(room.id)
  if (!hasGroups() || (!group && !isPlaced(room.id))) return ''
  const shared = sharedOf(room.id)
  const host = textOf(shared?.host, 100)
  const guests = listOf(shared?.guests)
    .map((guest) => textOf(guest, 100))
    .filter(Boolean)
  if (host && guests.length > 0) {
    const names = {
      host: isolate(host),
      guests: new Intl.ListFormat(lang).format(guests.map(isolate))
    }
    return h(
      'span',
      {
        class: 'org-tag org-tag--shared',
        title: t('A room of {host}, shared with {guests}', names)
      },
      h(
        'span',
        { class: 'org-tag__marks', 'aria-hidden': 'true' },
        h('span', { class: 'org-tag__mark' }, initialOf(host)),
        ...guests.map((guest) =>
          h('span', { class: 'org-tag__mark org-tag__mark--guest' }, initialOf(guest))
        )
      ),
      h('span', { class: 'org-tag__name' }, t('Room of {host}, shared with {guests}', names))
    )
  }
  const name = group ? group.name : t('Personal')
  return h(
    'span',
    {
      class: 'org-tag' + (group ? '' : ' org-tag--personal'),
      title: group
        ? t('A room of {name}', { name })
        : t('A personal room: no organisation runs it or sees it')
    },
    h(
      'span',
      { class: 'org-tag__mark', 'aria-hidden': 'true' },
      group ? initialOf(name) : icon('user')
    ),
    h('span', { class: 'org-tag__name' }, group ? t('Room of {name}', { name }) : name)
  )
}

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

export function setPanelOpen(open) {
  for (const [panel, button] of Object.entries(ui?.panels || {})) {
    button.setAttribute('aria-pressed', String(open === panel))
  }
  panelNow = open
  if (ui) paintMore()
}
