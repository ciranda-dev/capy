import * as events from '../../events.js'
import * as settings from '../../settings.js'
import * as privacy from '../../privacy.js'
import { icon } from '../../ui/icons.js'
import { h } from '../chat/dom.js'
import { getMe, onMe } from '../../me.js'
import {
  upcomingItems,
  isLoaded,
  onChange,
  roomName,
  roomMembers,
  nameOf,
  timeRange,
  join,
  joinable
} from './state.js'
import { between } from '../../commitments.js'
import { openDetail } from './detail.js'
import { t, liveWords } from '../../i18n.js'
import { chirp } from '../../media/tones.js'
import { attempt } from '../../safe.js'
import { joinLabel } from '../call/asks.js'

export const LEADS = liveWords(() => [
  ['off', t('Off')],
  ['0', t('At the start')],
  ['5', t('5 minutes before')],
  ['10', t('10 minutes before')],
  ['15', t('15 minutes before')]
])
const LATE = 60 * 1000
const MAX_HELD = 10

const bridge = window.bridge
const fired = new Set()
let banner = null
let shown = null
let held = []

export function mountReminders() {
  banner = h('div', { class: 'reminder', role: 'status', 'aria-live': 'polite', hidden: true })
  document.getElementById('pane')?.append(banner)
  events.on('open-call', ({ meeting }) => {
    if (shown && meeting?.meetingId === shown.meetingId) hideBanner()
  })
  onChange(() => {
    check()
    if (!isLoaded()) return
    const now = held
    held = []
    for (const [command, fn] of now) attempt(() => withItem(command, fn))
  })
  onMe((me) => {
    if (me === false) held = []
  })
  settings.onChange('meetingReminder', () => check())
  setInterval(() => attempt(() => check()), 15 * 1000)
  events.on('open-meeting', (command) => withItem(command, (item) => openDetail(item)))
  events.on('join-meeting', (command) => withItem(command, (item) => join(item)))
}

export function leadMinutes() {
  const value = String(settings.get('meetingReminder') ?? '10')
  return value === 'off' ? null : Number(value)
}

function withItem(command, fn) {
  if (getMe() === false) return
  if (!isLoaded()) {
    held = [...held, [command, fn]].slice(-MAX_HELD)
    return
  }
  const { meetingId, occurrence } = command
  const item = upcomingItems().find(
    (entry) => entry.meetingId === meetingId && entry.occurrence === occurrence
  )
  if (item) fn(item)
}

function check(now = Date.now()) {
  const lead = leadMinutes()
  if (shown) refreshBanner(now)
  if (lead === null) return
  for (const item of upcomingItems()) {
    if (item.cancelled || item.answer === 'no') continue
    const at = item.start - lead * 60000
    const key = item.meetingId + '@' + item.occurrence + '@' + lead + '@' + item.start
    if (fired.has(key) || now < at || now > item.start + LATE || now >= item.end) continue
    fired.add(key)
    attempt(() => remind(item, lead, now))
  }
}

function remind(item, lead, now) {
  const minutes = Math.max(0, Math.round((item.start - now) / 60000))
  const title =
    minutes <= 0
      ? t('{title} is starting', { title: item.title })
      : t('{title} starts in {count} min', { title: item.title, count: minutes })
  const owed = owedLine(item.roomId)
  const body = roomName(item.roomId) + ' · ' + timeRange(item) + (owed ? '\n' + owed : '')
  if (bridge.notify && !settings.get('dnd') && settings.get('notifications') !== false) {
    const hidden = privacy.on()
    bridge.notify({
      roomId: item.roomId,
      title: hidden ? t('Meeting reminder') : title,
      body: hidden ? '' : body,
      silent: true,
      meeting: { meetingId: item.meetingId, occurrence: item.occurrence },
      join: joinLabel(item.roomId, t('Join'))
    })
    if (settings.get('sound') !== false) chirp()
  }
  showBanner(item, lead)
}

function showBanner(item) {
  shown = item
  refreshBanner(Date.now())
  banner.hidden = false
  banner.parentElement?.classList.add('has-reminder')
}

function refreshBanner(now) {
  const item =
    upcomingItems().find(
      (entry) => entry.meetingId === shown.meetingId && entry.occurrence === shown.occurrence
    ) || shown
  if (item.cancelled || now >= item.end) {
    hideBanner()
    return
  }
  const minutes = Math.ceil((item.start - now) / 60000)
  const text =
    minutes <= 0
      ? t('{title} is on now', { title: item.title })
      : t('{title} starts in {count} min', { title: item.title, count: minutes })
  const close = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--quiet reminder__close',
      'aria-label': t('Dismiss'),
      title: t('Dismiss')
    },
    icon('x')
  )
  close.addEventListener('click', () => hideBanner())
  const open = h(
    'button',
    { type: 'button', class: 'reminder__text' },
    icon('bell'),
    h('strong', { class: 'reminder__title' }, text),
    h('span', { class: 'reminder__where' }, roomName(item.roomId) + ' · ' + timeRange(item)),
    h('span', { class: 'reminder__owed' }, owedLine(item.roomId))
  )
  open.addEventListener('click', () => openDetail(item))
  banner.replaceChildren(open)
  const word = joinable(item, now) ? joinLabel(item.roomId, t('Join')) : null
  if (word !== null) {
    const go = h(
      'button',
      { type: 'button', class: 'btn btn--sm btn--join reminder__join' },
      icon('phone'),
      word
    )
    go.addEventListener('click', () => {
      hideBanner()
      join(item)
    })
    banner.append(go)
  }
  banner.append(close)
}

function owedLine(roomId) {
  const people = roomMembers(roomId)
    .filter((member) => !member.me)
    .map((member) => member.key)
  const { owe, owed } = between(people)
  const said = [
    ...owe.map((one) =>
      t('You owe {name} “{title}”', { name: nameOf(roomId, one.with), title: one.title })
    ),
    ...owed.map((one) =>
      t('{name} owes you “{title}”', { name: nameOf(roomId, one.with), title: one.title })
    )
  ]
  return said.join(' · ')
}

function hideBanner() {
  shown = null
  banner.hidden = true
  banner.parentElement?.classList.remove('has-reminder')
  banner.replaceChildren()
}
