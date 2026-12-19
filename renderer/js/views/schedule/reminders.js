// Reminders: before each meeting you haven't said you can't go to, a notification (when notifications are on and Do not disturb is off; clicking it opens the meeting, Join joins) and a banner over the app ("Standup starts in 5 min · Join"). How early comes from Settings → Notifications: off, at the start, or 5, 10 (the default) or 15 minutes before. The window keeps running when it's hidden, so reminders come with Capy in the background.
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import * as privacy from '../../privacy.js'
import { icon } from '../../ui/icons.js'
import { h } from '../chat/dom.js'
import { upcomingItems, onChange, roomName, timeRange, join, joinable } from './state.js'
import { openDetail } from './detail.js'
import { t, liveWords } from '../../i18n.js'
import { chirp } from '../../media/tones.js'
import { attempt } from '../../safe.js'
import { joinLabel } from '../call/asks.js' // Ask to join

export const LEADS = liveWords(() => [
  ['off', t('Off')],
  ['0', t('At the start')],
  ['5', t('5 minutes before')],
  ['10', t('10 minutes before')],
  ['15', t('15 minutes before')]
])
// A reminder comes from its moment until just after the start: a meeting scheduled for in two
// minutes, or a computer that slept through the moment, still gets one
const LATE = 60 * 1000

const bridge = window.bridge
const fired = new Set() // meetingId@occurrence@lead, reminded already
let banner = null
let shown = null // the occurrence the banner is about

export function mountReminders() {
  banner = h('div', { class: 'reminder', role: 'status', 'aria-live': 'polite', hidden: true })
  document.getElementById('pane')?.append(banner)
  // Joining the meeting (from anywhere) is what the reminder was for
  events.on('open-call', ({ meeting }) => {
    if (shown && meeting?.meetingId === shown.meetingId) hideBanner()
  })
  onChange(() => check())
  settings.onChange('meetingReminder', () => check())
  setInterval(() => attempt(() => check()), 15 * 1000)
  // From a notification: open it, or join it
  events.on('open-meeting', (command) => withItem(command, (item) => openDetail(item)))
  events.on('join-meeting', (command) => withItem(command, (item) => join(item)))
}

export function leadMinutes() {
  const value = String(settings.get('meetingReminder') ?? '10')
  return value === 'off' ? null : Number(value)
}

function withItem({ meetingId, occurrence }, fn) {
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
    // One meeting whose reminder can't be made is reported; the next one still gets its own
    attempt(() => remind(item, lead, now))
  }
}

function remind(item, lead, now) {
  const minutes = Math.max(0, Math.round((item.start - now) / 60000))
  const title =
    minutes <= 0
      ? t('{title} is starting', { title: item.title })
      : t('{title} starts in {count} min', { title: item.title, count: minutes })
  const body = roomName(item.roomId) + ' · ' + timeRange(item)
  if (bridge.notify && !settings.get('dnd') && settings.get('notifications') !== false) {
    // with the privacy screen on, a notification names no meeting and no room
    const hidden = privacy.on()
    bridge.notify({
      roomId: item.roomId,
      title: hidden ? t('Meeting reminder') : title,
      body: hidden ? '' : body,
      silent: true, // Capy's own chirp, as a message's
      meeting: { meetingId: item.meetingId, occurrence: item.occurrence },
      // its Join says Ask to join while the room's switch holds you, and is none in the minute after a denial (main writes the button)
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
    h('span', { class: 'reminder__where' }, roomName(item.roomId) + ' · ' + timeRange(item))
  )
  open.addEventListener('click', () => openDetail(item))
  banner.replaceChildren(open)
  // Ask to join while the room's switch holds you; none in the minute after a denial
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

function hideBanner() {
  shown = null
  banner.hidden = true
  banner.parentElement?.classList.remove('has-reminder')
  banner.replaceChildren()
}
