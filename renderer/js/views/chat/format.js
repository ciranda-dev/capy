import { t, lang, clockLocale, capital, liveWords } from '../../i18n.js'

const clock = liveWords(
  () => new Intl.DateTimeFormat(clockLocale, { hour: '2-digit', minute: '2-digit' })
)
const weekday = liveWords(() => new Intl.DateTimeFormat(lang, { weekday: 'long' }))
const weekdayShort = liveWords(() => new Intl.DateTimeFormat(lang, { weekday: 'short' }))
const monthDay = liveWords(() => new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric' }))
const fullDate = liveWords(
  () => new Intl.DateTimeFormat(lang, { month: 'long', day: 'numeric', year: 'numeric' })
)
const shortDate = liveWords(
  () =>
    new Intl.DateTimeFormat(clockLocale, {
      day: 'numeric',
      month: 'numeric',
      year: '2-digit'
    })
)
const MINUTE = 60 * 1000
const DAY = 24 * 60 * 60 * 1000

function valid(at) {
  return typeof at === 'number' && Math.abs(at) <= 8.64e15
}

function startOfDay(at) {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function daysAgo(at, now = Date.now()) {
  return Math.round((startOfDay(now) - startOfDay(at)) / DAY)
}

export function timeOf(at) {
  if (!valid(at)) return ''
  return clock.format(at)
}

export function dayLabel(at) {
  if (!valid(at)) return ''
  const ago = daysAgo(at)
  if (ago <= 0) return t('Today')
  if (ago === 1) return t('Yesterday')
  if (ago < 7) return capital(weekday.format(at))
  return capital(fullDate.format(at))
}

export function shortWhen(at, now = Date.now()) {
  if (!valid(at)) return ''
  if (Math.abs(now - at) < MINUTE) return t('now')
  const ago = daysAgo(at, now)
  if (ago <= 0) return clock.format(at)
  if (ago === 1) return t('Yesterday')
  if (ago < 7) return capital(weekdayShort.format(at))
  if (new Date(at).getFullYear() === new Date(now).getFullYear()) return monthDay.format(at)
  return shortDate.format(at)
}

export function sinceOf(at, now = Date.now()) {
  if (!valid(at)) return ''
  const ago = now - at
  if (ago < MINUTE) return t('now')
  if (ago < 60 * MINUTE) return t('{count} min', { count: Math.floor(ago / MINUTE) })
  if (ago < DAY && daysAgo(at, now) <= 0) {
    return t('{count} h', { count: Math.floor(ago / (60 * MINUTE)) })
  }
  return shortWhen(at, now)
}

export function sameDay(a, b) {
  return new Date(a).toDateString() === new Date(b).toDateString()
}
