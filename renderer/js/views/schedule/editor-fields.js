// The meeting dialog's templates and limits, and the state it starts from
import { icon } from '../../ui/icons.js'
import { select as uiSelect } from '../../ui/select.js'
import { h } from '../chat/dom.js'
import { t, lang, capital, liveWords } from '../../i18n.js'
import { each, listOf, numberOf, textOf } from '../../safe.js'
import { TEXT, COUNT } from '../../limits.js'
import { myZone, cityOf, roomName, repeats, repeatLabel } from './state.js'

export const TEMPLATES = liveWords(() => ({
  meeting: { label: t('Meeting'), icon: 'calendar', minutes: 30, freq: 'none', agenda: [] },
  standup: {
    label: t('Standup'),
    icon: 'repeat',
    minutes: 15,
    freq: 'weekdays',
    agenda: [
      [t('Yesterday'), 5],
      [t('Today'), 5],
      [t('Blockers'), 5]
    ]
  },
  'one-on-one': {
    label: t('1:1'),
    icon: 'users',
    minutes: 30,
    freq: 'weekly',
    agenda: [
      [t('Wins'), 5],
      [t('Challenges'), 10],
      [t('Feedback'), 10],
      [t('Next steps'), 5]
    ]
  },
  interview: {
    label: t('Interview'),
    icon: 'user',
    minutes: 60,
    freq: 'none',
    agenda: [
      [t('Introductions'), 5],
      [t('Their experience'), 15],
      [t('System design'), 30],
      [t('Their questions'), 10]
    ]
  }
}))

export const LENGTHS = [15, 30, 45, 60, 90, 120]

export const WEEKDAY_LETTERS = liveWords(() => [
  t('S|Sunday'),
  t('M|Monday'),
  t('T|Tuesday'),
  t('W|Wednesday'),
  t('T|Thursday'),
  t('F|Friday'),
  t('S|Saturday')
])

export const WEEKDAY_NAMES = liveWords(() => [
  t('Sunday'),
  t('Monday'),
  t('Tuesday'),
  t('Wednesday'),
  t('Thursday'),
  t('Friday'),
  t('Saturday')
])

// What capy-worker's rules.js takes of a meeting: a peer's record is read against it
export const MAX_AGENDA = COUNT.agendaItems

const MAX_TITLE = TEXT.meetingTitle.max

const MAX_DESCRIPTION = TEXT.meetingDescription.max

const MIN_LENGTH = 5

const MAX_LENGTH = 12 * 60

const MAX_ITEM_MINUTES = 240

const MAX_ITEM_NOTES = 500

const DATE = /^\d{4}-\d{2}-\d{2}$/

export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const FREQS = ['none', 'daily', 'weekdays', 'weekly', 'biweekly', 'monthly']

export const MAX_SLOTS = COUNT.proposalSlotsMax // find a time's 2 to 8 times

export const MIN_SLOTS = COUNT.proposalSlotsMin

// What a peer's record may say is read as the type it should be, else the default (never a throw)

export function templateOf(id) {
  return typeof id === 'string' && Object.hasOwn(TEMPLATES, id) ? id : 'meeting'
}

export function dateOr(value, fallback) {
  if (typeof value !== 'string' || !DATE.test(value)) return fallback
  const [, month, day] = value.split('-').map(Number)
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? value : fallback
}

function timeOr(value, fallback) {
  return typeof value === 'string' && TIME.test(value) ? value : fallback
}

export function zoneOr(value, fallback) {
  if (typeof value !== 'string' || value.length > 100) return fallback
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return value
  } catch {
    return fallback
  }
}

export function minutesOf(value, fallback) {
  const minutes = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(minutes)) return fallback
  return Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, Math.round(minutes)))
}

function freqOf(value) {
  return typeof value === 'string' && FREQS.includes(value) ? value : 'none'
}

function daysOf(value) {
  const days = listOf(value).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
  return [...new Set(days)]
}

function agendaItem(raw) {
  if (!raw || typeof raw !== 'object') throw new TypeError('an agenda item is not an object')
  return {
    ...raw,
    id: textOf(raw.id, 40) || Math.random().toString(36).slice(2, 10),
    title: textOf(raw.title, MAX_TITLE),
    minutes: Math.max(0, Math.min(MAX_ITEM_MINUTES, Math.round(numberOf(raw.minutes, 0)))),
    owner: textOf(raw.owner, 130) || null,
    notes: textOf(raw.notes, MAX_ITEM_NOTES),
    open: false
  }
}

function agendaOf(list) {
  return each(listOf(list).slice(0, MAX_AGENDA), agendaItem)
}

export function roomLabel(roomId) {
  return textOf(roomName(roomId), 100) || t('a room')
}

export function initialState({
  roomId = null,
  date = null,
  meeting = null,
  item = null,
  scope: asked,
  seed = null
}) {
  if (meeting) {
    const scope = repeats(meeting) && item ? asked || 'this' : 'all'
    const source = scope === 'this' ? item : meeting
    const repeat = meeting.repeat && typeof meeting.repeat === 'object' ? meeting.repeat : {}
    const fallback = localDate(nextSlot())
    const seriesDate = dateOr(meeting.date, fallback)
    const seriesTime = timeOr(meeting.time, localTime(nextSlot()))
    return {
      roomId,
      scope,
      template: templateOf(meeting.template),
      title: textOf(source.title, MAX_TITLE),
      titleTouched: true,
      date: scope === 'this' ? dateOr(item.date, seriesDate) : seriesDate,
      time: scope === 'this' ? timeOr(item.time, seriesTime) : seriesTime,
      tz: zoneOr(meeting.tz, myZone()),
      minutes: minutesOf(source.minutes, 30),
      freq: freqOf(repeat.freq),
      days: daysOf(repeat.days),
      until: dateOr(repeat.until, null),
      description: textOf(source.description, MAX_DESCRIPTION),
      agenda: agendaOf(source.agenda),
      agendaTouched: true,
      mode: 'one',
      slots: [],
      slotsTouched: false
    }
  }
  const start = nextSlot()
  const state = {
    roomId,
    scope: 'all',
    template: 'meeting',
    title: '',
    titleTouched: false,
    date: dateOr(date, localDate(start)),
    time: localTime(start),
    tz: myZone(),
    minutes: 30,
    freq: 'none',
    days: [],
    until: null,
    description: '',
    agenda: [],
    agendaTouched: false,
    mode: 'one', // or 'propose', with its times
    slots: [],
    slotsTouched: false
  }
  // "Schedule the next one": the call's meeting a week on; nothing is saved until Schedule is pressed
  if (seed && typeof seed === 'object') {
    const seedTitle = textOf(seed.title, MAX_TITLE)
    if (seedTitle) {
      state.title = seedTitle
      state.titleTouched = true
    }
    if (seed.minutes) state.minutes = minutesOf(seed.minutes, state.minutes)
    if (typeof seed.template === 'string' && Object.hasOwn(TEMPLATES, seed.template)) {
      state.template = seed.template
    }
    state.date = dateOr(seed.date, state.date)
    state.time = timeOr(seed.time, state.time)
    if (typeof seed.tz === 'string' && zones().includes(seed.tz)) state.tz = seed.tz
    const seedDescription = textOf(seed.description, MAX_DESCRIPTION)
    if (seedDescription) state.description = seedDescription
    const seedAgenda = agendaOf(seed.agenda)
    if (seedAgenda.length) {
      state.agenda = seedAgenda
      state.agendaTouched = true
    }
  }
  return state
}

function nextSlot() {
  const at = new Date(Date.now() + 5 * 60000)
  at.setSeconds(0, 0)
  at.setMinutes(at.getMinutes() < 30 ? 30 : 60)
  return at
}

export function newItem(title, minutes) {
  return {
    id: Math.random().toString(36).slice(2, 10),
    title,
    minutes,
    owner: null,
    notes: '',
    open: false
  }
}

export function select(label, options, value, onChange) {
  const element = uiSelect({
    label,
    className: 'input input--select sched-select',
    options: options.map(([id, text]) => ({ value: String(id), label: text })),
    value: String(value)
  })
  element.addEventListener('change', () => onChange(element.value))
  return element
}

export function labelled(text, field) {
  return h('label', { class: 'sched-label' }, h('span', { class: 'input-label' }, text), field)
}

export function lengthName(minutes) {
  const total = Math.max(0, numberOf(minutes, 0))
  if (total < 60) return t('{count} min', { count: total })
  const hours = Math.floor(total / 60)
  const rest = total % 60
  return rest ? t('{hours} h {minutes} min', { hours, minutes: rest }) : t('{hours} h', { hours })
}

export function zones() {
  const mine = myZone()
  let list = []
  try {
    list = Intl.supportedValuesOf('timeZone')
  } catch {}
  return [mine, ...list.filter((tz) => tz !== mine)]
}

function pad(n) {
  return String(n).padStart(2, '0')
}

function localDate(at) {
  return at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate())
}

function localTime(at) {
  return pad(at.getHours()) + ':' + pad(at.getMinutes())
}

export function weekdayOf(date) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

export function plusDays(date, days) {
  const [y, m, d] = date.split('-').map(Number)
  const at = new Date(Date.UTC(y, m - 1, d + days))
  return at.getUTCFullYear() + '-' + pad(at.getUTCMonth() + 1) + '-' + pad(at.getUTCDate())
}

export function shortDate(date) {
  const text = textOf(date, 20)
  if (!DATE.test(text)) return text
  const [y, m, d] = text.split('-').map(Number)
  const at = new Date(y, m - 1, d)
  if (Number.isNaN(at.getTime())) return text
  return capital(
    new Intl.DateTimeFormat(lang, { weekday: 'short', month: 'short', day: 'numeric' }).format(at)
  )
}

// the worker works the real dates out, the same on every peer
export function instantOf(date, time, tz) {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  const wall = Date.UTC(y, m - 1, d, hh, mm)
  const offset = (at) => {
    try {
      const parts = {}
      const format = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      })
      for (const part of format.formatToParts(new Date(at))) parts[part.type] = part.value
      const seen = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute)
      return seen - (at - (at % 60000))
    } catch {
      return 0
    }
  }
  return wall - offset(wall - offset(wall))
}

export function proposeSummaryOf(state) {
  const count = state.slots.length
  let text = t('{count} times proposed · {length}', { count, length: lengthName(state.minutes) })
  if (state.tz !== myZone()) text += ' · ' + t('Times in {city}', { city: cityOf(state.tz) })
  return [icon('clock'), h('span', {}, text)]
}

export function summaryOf(state) {
  const parts = [icon('clock')]
  const start = instantOf(state.date, state.time, state.tz)
  if (!Number.isFinite(start)) return parts
  const mine = state.tz === myZone()
  const local = new Intl.DateTimeFormat(lang, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(start)
  let text = capital(local) + ', ' + lengthName(state.minutes)
  if (!mine) text += ' · ' + t('your time')
  if (state.scope !== 'this' && state.freq !== 'none') {
    text +=
      ' · ' +
      repeatLabel({
        date: state.date,
        repeat: { freq: state.freq, days: state.days, until: state.until }
      })
  }
  parts.push(h('span', {}, text))
  return parts
}
