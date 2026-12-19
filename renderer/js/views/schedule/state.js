// What the window knows of scheduled meetings: each room's meetings as the worker sends them
// ('meetings'), and the occurrences coming up across rooms ('upcoming'), whose dates the worker
// works out (workers/lib/schedule.js). Times show in this computer's time zone; a meeting keeps
// its own, and says so when it differs. Everything a peer wrote goes on screen as text
// (textContent), never as HTML.
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { getMe, onMe, tagOf } from '../../me.js'
import { attempt, within } from '../../safe.js'
import { t, lang, clockLocale, capital, liveWords } from '../../i18n.js'

export const JOIN_EARLY = 10 * 60 * 1000 // Join turns on this long before a meeting starts
export const DAY = 24 * 60 * 60 * 1000
const WINDOW = 42 * DAY // how far ahead the Upcoming list looks

const meetings = new Map() // room id -> [meeting], as getMeetings in workers/lib/account.js
const rooms = new Map() // room id -> { id, name }
const members = new Map() // room id -> [{ key, tag, name, look, me }]
const callIds = new Map() // room id -> the id of its call now, or null
const listeners = new Set()
let upcoming = [] // the occurrences from the start of today to WINDOW ahead, by start
let loaded = false // the first answer came
let refreshTimer = null
let nextRef = 0

// What the worker sent as a list of records: only the objects in it (a peer's null or number in a
// list, or no list at all, is nothing to draw)
function records(list) {
  return Array.isArray(list) ? list.filter((item) => item !== null && typeof item === 'object') : []
}

export function mountState() {
  bus.on('rooms', ({ rooms: list }) => {
    for (const room of records(list)) rooms.set(room.id, room)
    refresh()
  })
  bus.on('members', ({ roomId, members: list }) => {
    members.set(roomId, records(list))
    changed()
  })
  // A room you left: its meetings go from Upcoming
  bus.on('room-left', ({ roomId }) => {
    rooms.delete(roomId)
    members.delete(roomId)
    meetings.delete(roomId)
    refresh()
  })
  bus.on('meetings', ({ roomId, meetings: list }) => {
    meetings.set(roomId, records(list))
    changed()
    refresh()
  })
  bus.on('upcoming', ({ ref, items }) => {
    if (ref !== 'upcoming') return
    upcoming = records(items)
    loaded = true
    changed()
  })
  // A call that starts or ends changes which occurrence is on
  bus.on('call', ({ roomId, callId = null }) => {
    if (callIds.get(roomId) === callId) return
    callIds.set(roomId, callId)
    refresh()
  })
  // The window rolls on: today becomes yesterday, Join turns on
  setInterval(() => refresh(), 30 * 1000)
  onMe((me) => {
    if (me !== false) return
    meetings.clear()
    members.clear()
    upcoming = []
    loaded = false
    changed()
  })
}

// Asks the worker for what's coming up again (a few changes at once make one ask)
export function refresh() {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => {
    const from = startOfDay(Date.now())
    bus.send('get-upcoming', { from, to: from + WINDOW, ref: 'upcoming' })
  }, 120)
}

// The occurrences in [from, to), for a month the list doesn't reach
export function fetchRange(from, to) {
  const ref = 'range:' + ++nextRef
  const answer = bus.once('upcoming', (message) => message.ref === ref)
  bus.send('get-upcoming', { from, to, ref })
  // A room that never answers rejects after 15 s, so a month waiting on it can say so
  return within(answer, 15000, t('The room did not answer')).then((message) =>
    records(message.items)
  )
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function changed() {
  // A listener that throws is reported once; the others (the banner, the list) still hear it
  for (const fn of listeners) attempt(fn)
}

export function isLoaded() {
  return loaded
}

export function upcomingItems() {
  return upcoming
}

export function roomMeetings(roomId) {
  return meetings.get(roomId) || []
}

export function meetingOf(roomId, meetingId) {
  return roomMeetings(roomId).find((meeting) => meeting.id === meetingId) || null
}

export function roomName(roomId) {
  return rooms.get(roomId)?.name || t('a room')
}

// Why this device can't answer in a room now, in the worker's words, or null: a member has to
// let it in first, or the room's owner removed you
export function lockedOut(roomId) {
  const room = rooms.get(roomId)
  if (room?.waiting) return t('Waiting for a member to let this device in')
  if (room?.banned) return t('The room’s owner removed you from this room')
  return null
}

export function listedRooms() {
  return [...rooms.values()].sort((a, b) => (a.info?.at ?? 0) - (b.info?.at ?? 0))
}

export function roomMembers(roomId) {
  return members.get(roomId) || []
}

// Someone in a room by identity key: { key, tag, name, look, me }
export function person(roomId, key) {
  const me = getMe()
  if (me && key === me.key) return { ...me, me: true }
  const member = roomMembers(roomId).find((entry) => entry.key === key)
  return member || { key, tag: tagOf(key), name: null, look: 0 }
}

export function nameOf(roomId, key) {
  const who = person(roomId, key)
  return who.me ? t('you') : who.name || '#' + who.tag
}

// The occurrence of a meeting by its date, from what's coming up, else worked out from the
// meeting itself (one far off, or one the list hasn't reached)
export function occurrenceOf(roomId, meetingId, occurrence) {
  const found = upcoming.find(
    (item) =>
      item.roomId === roomId && item.meetingId === meetingId && item.occurrence === occurrence
  )
  return found || null
}

// The room's next occurrence that isn't over or cancelled (or the one whose call is going)
export function nextInRoom(roomId, now = Date.now()) {
  return (
    upcoming.find(
      (item) => item.roomId === roomId && !item.cancelled && (item.end > now || item.callId)
    ) || null
  )
}

// The meeting's next occurrence that isn't over or cancelled
export function nextOfMeeting(roomId, meetingId, now = Date.now()) {
  return (
    upcoming.find(
      (item) =>
        item.roomId === roomId &&
        item.meetingId === meetingId &&
        !item.cancelled &&
        (item.end > now || item.callId)
    ) || null
  )
}

// From JOIN_EARLY before it starts until it ends, or while the call that is it goes on
export function joinable(item, now = Date.now()) {
  if (!item || item.cancelled) return false
  return !!item.callId || (now >= item.start - JOIN_EARLY && now < item.end)
}

export function isOn(item, now = Date.now()) {
  return !!item && !item.cancelled && ((now >= item.start && now < item.end) || !!item.callId)
}

// Going, maybe or can't: for yourself, on this occurrence. The list shows it at once
export function answer(item, value) {
  const me = getMe()
  bus.send('rsvp', {
    roomId: item.roomId,
    meetingId: item.meetingId,
    occurrence: item.occurrence,
    answer: value
  })
  for (const entry of upcoming) {
    if (entry.meetingId !== item.meetingId || entry.occurrence !== item.occurrence) continue
    entry.answer = value
    if (me) entry.rsvps = { ...entry.rsvps, [me.key]: value }
  }
  changed()
}

// Joining a meeting: the lobby of its room's call, the call then that occurrence
export function join(item) {
  events.emit('open-call', {
    roomId: item.roomId,
    meeting: { meetingId: item.meetingId, occurrence: item.occurrence, title: item.title }
  })
}

const clock = liveWords(
  () => new Intl.DateTimeFormat(clockLocale, { hour: '2-digit', minute: '2-digit' })
)
const weekdayShort = liveWords(() => new Intl.DateTimeFormat(lang, { weekday: 'short' }))
const longDay = liveWords(
  () => new Intl.DateTimeFormat(lang, { weekday: 'long', month: 'long', day: 'numeric' })
)
const shortDay = liveWords(
  () =>
    new Intl.DateTimeFormat(lang, {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    })
)
const monthDay = liveWords(() => new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric' }))

export function myZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

export function startOfDay(at) {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function timeOf(at) {
  return clock.format(at)
}

export function timeRange(item) {
  return clock.format(item.start) + ' – ' + clock.format(item.end)
}

// Today, Tomorrow, Wednesday, or Wed, Oct 21
export function dayName(at, { long = false } = {}) {
  const days = Math.round((startOfDay(at) - startOfDay(Date.now())) / DAY)
  if (days === 0) return t('Today')
  if (days === 1) return t('Tomorrow')
  if (days === -1) return t('Yesterday')
  return capital(long ? longDay.format(at) : shortDay.format(at))
}

export function when(item) {
  return dayName(item.start) + ' · ' + timeRange(item)
}

// "now", "in 25 min", "in 2 h", "tomorrow 09:30", "Wed 09:30"
export function relative(item, now = Date.now()) {
  if (isOn(item, now)) return item.callId ? t('now') : t('scheduled now') // a call, or the plan
  const ms = item.start - now
  if (ms <= 0) return t('ended')
  const minutes = Math.ceil(ms / 60000)
  if (minutes < 60) return t('in {count} min', { count: minutes })
  if (minutes < 12 * 60) return t('in {count} h', { count: Math.round(minutes / 60) })
  const days = Math.round((startOfDay(item.start) - startOfDay(now)) / DAY)
  if (days === 1) return t('tomorrow {time}', { time: clock.format(item.start) })
  if (days < 7) return weekdayShort.format(item.start) + ' ' + clock.format(item.start)
  return monthDay.format(item.start)
}

// Its own time where it was scheduled, when that zone isn't this one: "14:30 in Lisbon"
export function zoneNote(item) {
  if (!item.tz || item.tz === myZone()) return ''
  let theirs
  try {
    theirs = new Intl.DateTimeFormat(clockLocale, {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: item.tz
    }).format(item.start)
  } catch {
    return ''
  }
  if (theirs === clock.format(item.start)) return ''
  return t('{time} in {city}', { time: theirs, city: cityOf(item.tz) })
}

export function cityOf(tz) {
  return tz.split('/').pop().replace(/_/g, ' ')
}

const WEEKDAYS = liveWords(() => [
  t('Sun'),
  t('Mon'),
  t('Tue'),
  t('Wed'),
  t('Thu'),
  t('Fri'),
  t('Sat')
])

function weekdayOfDate(date) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

// "Every weekday", "Weekly on Mon, Wed", "Monthly on day 19", "until Dec 18"
export function repeatLabel({ repeat, date }) {
  const days = repeat.days?.length ? repeat.days : [weekdayOfDate(date)]
  const names = days.map((day) => WEEKDAYS[day]).join(', ')
  const label =
    {
      none: t("Doesn't repeat"),
      daily: t('Every day'),
      weekdays: t('Every weekday'),
      weekly: t('Weekly on {days}', { days: names }),
      biweekly: t('Every 2 weeks on {days}', { days: names }),
      monthly: t('Monthly on day {day}', { day: Number(date.slice(8)) })
    }[repeat.freq] || t("Doesn't repeat")
  if (repeat.freq === 'none' || !repeat.until) return label
  const [y, m, d] = repeat.until.split('-').map(Number)
  return t('{repeat}, until {date}', {
    repeat: label,
    date: monthDay.format(new Date(y, m - 1, d))
  })
}

export function repeats(meeting) {
  return meeting.repeat?.freq && meeting.repeat.freq !== 'none'
}

// Minutes of agenda against the meeting's length
export function agendaMinutes(agenda) {
  return (agenda || []).reduce((sum, item) => sum + (item.minutes || 0), 0)
}

// Who answered what: { yes: [keys], maybe: [keys], no: [keys] }
export function answersOf(item) {
  const out = { yes: [], maybe: [], no: [] }
  for (const [key, value] of Object.entries(item.rsvps || {})) out[value]?.push(key)
  return out
}

// The .ics of the series, or of one occurrence: saved where you choose
export async function saveIcs(roomId, meetingId, occurrence = null, title = 'meeting') {
  const answer = bus.once(
    'ics',
    (message) =>
      message.roomId === roomId &&
      message.meetingId === meetingId &&
      (message.occurrence ?? null) === occurrence
  )
  bus.send('get-ics', { roomId, meetingId, occurrence })
  const { ics } = await within(answer, 15000, t('The room did not answer'))
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName(title) + '.ics'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function fileName(title) {
  const name = String(title)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 60)
  return name || 'meeting'
}

// The meeting as text to paste anywhere
export function detailsText(item, meeting) {
  const lines = [item.title, when(item) + ' (' + myZone() + ')']
  const note = zoneNote(item)
  if (note) lines.push(note)
  if (meeting && repeats(meeting)) lines.push(repeatLabel(meeting))
  lines.push(t('Room: {room} in Capy', { room: roomName(item.roomId) }))
  if (item.description) lines.push('', item.description)
  if (item.agenda?.length) {
    lines.push('', t('Agenda'))
    item.agenda.forEach((entry, i) => {
      const extra = [entry.minutes ? t('{count} min', { count: entry.minutes }) : '']
      if (entry.owner) extra.push(nameOf(item.roomId, entry.owner))
      const tail = extra.filter(Boolean).join(' · ')
      lines.push(i + 1 + '. ' + entry.title + (tail ? ' · ' + tail : ''))
    })
  }
  const going = answersOf(item).yes.map((key) => nameOf(item.roomId, key))
  if (going.length) lines.push('', t('Going: {names}', { names: going.join(', ') }))
  return lines.join('\n') + '\n'
}
