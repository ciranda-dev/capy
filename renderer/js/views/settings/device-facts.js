// What Settings → Devices, the device link and the remove confirm say of each device: only what is truly known. Its name
// is its label (device-label.js: its type and the code from its writer key, or the name you gave it, never the
// computer's own), the platform what it gave of itself; "Added" is when it came in, and "from" the device that added it
// (a linked one's); "Last open" is the hour mark that device writes while it's open, as far as it has reached this one,
// so it can lag and it never says online (the account has no presence). Pure but for t() and the page's language
// (test/devices-settings.js loads it on the fake DOM)
import { t, lang } from '../../i18n.js'

const HOUR = 60 * 60 * 1000
const PHONES = new Set(['ios', 'android'])
// The systems a device reports (os.platform() in the worker), by their own names: not words to
// translate
const PLATFORMS = {
  darwin: 'macOS',
  win32: 'Windows',
  linux: 'Linux',
  ios: 'iOS',
  android: 'Android'
}

// laptop or phone: what the platform says; anything else is a computer
export function iconOf(platform) {
  return PHONES.has(platform) ? 'smartphone' : 'laptop'
}

export function platformName(platform) {
  if (typeof platform !== 'string' || !platform) return ''
  return PLATFORMS[platform] || platform
}

// "May 3, 2026", or a dash when the date isn't one (Intl throws on a date that isn't)
export function dateOf(time, language = lang) {
  if (time === null || time === undefined) return '—'
  const date = new Date(time)
  if (Number.isNaN(date.getTime())) return '—'
  try {
    return date.toLocaleDateString(language, { day: 'numeric', month: 'short', year: 'numeric' })
  } catch {
    return '—'
  }
}

// "3 days ago" and the like, as the Settings tabs say it
export function agoOf(time, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - time) / 1000))
  const units = [
    [31536000, () => t('1 year ago'), (count) => t('{count} years ago', { count })],
    [2592000, () => t('1 month ago'), (count) => t('{count} months ago', { count })],
    [86400, () => t('1 day ago'), (count) => t('{count} days ago', { count })],
    [3600, () => t('1 hour ago'), (count) => t('{count} hours ago', { count })],
    [60, () => t('1 minute ago'), (count) => t('{count} minutes ago', { count })]
  ]
  for (const [size, one, many] of units) {
    const count = Math.floor(seconds / size)
    if (count >= 1) return count === 1 ? one() : many(count)
  }
  return t('just now')
}

// "Open now" (this device), "Open in the last hour", "Last open 3 days ago", or nothing for a
// device that was added and never opened (its pill says so)
export function openText(device, now = Date.now()) {
  if (device.me) return t('Open now')
  if (!device.opened) return ''
  if (typeof device.seen !== 'number') return ''
  if (now - device.seen < HOUR) return t('Open in the last hour')
  return t('Last open {when}', { when: agoOf(device.seen, now) })
}

// "macOS · Added May 3, 2026 from Mac · i1hp55 · Open in the last hour"
export function lineOf(device, now = Date.now(), language = lang) {
  const date = dateOf(device.at, language)
  const added = device.by
    ? t('Added {date} from {name}', { date, name: device.by })
    : t('Added {date}', { date })
  return [platformName(device.platform), added, openText(device, now)].filter(Boolean).join(' · ')
}

// This device's row first, then the others oldest first
export function ordered(devices) {
  const list = devices.filter((device) => device && !device.broken)
  return [...list.filter((d) => d.me), ...list.filter((d) => !d.me).sort((a, b) => a.at - b.at)]
}

// Where devices are added from: 'words' (this device keeps the 24 words), 'linked' (another
// device on the list does) or 'none' (no device on the list keeps them)
export function addStateOf(devices) {
  const me = devices.find((device) => device.me)
  if (me?.words) return 'words'
  return devices.some((device) => device.words && !device.me) ? 'linked' : 'none'
}

// The device that keeps the words, other than this one, or null
export function wordsDeviceOf(devices) {
  return devices.find((device) => device.words && !device.me && !device.broken) || null
}

// What the remove confirm says of a device: a current one is signed out and erases itself, an
// older one forgets the words and keeps its data; one that keeps the words gets the warning and
// the tick. { body, warning, check }
export function removeTextOf(device) {
  const name = device.name
  const body = device.current
    ? t(
        '{name} is signed out of your account. Your devices stop taking anything it sends and stop giving it the keys to new messages. The next time it connects, Capy on it erases what it kept of your account. Until then, and for good if it never connects, what it already has stays on it.',
        { name }
      )
    : t(
        '{name} stops writing to your account and your rooms. The next time it connects it forgets your 24 words; what it kept stays on it. It still knows your words until then.',
        { name }
      )
  if (!device.words) return { body, warning: null, check: null }
  return {
    body,
    warning: t(
      '{name} keeps your 24 words. Removed, it forgets them. If you don’t have them on paper, nobody can add devices or recover your account after this.',
      { name }
    ),
    check: t('I have my 24 words on paper')
  }
}

export const REMOVE_FOOT = () =>
  t(
    'A room’s key can’t be changed, so a copy of Capy changed to ignore this could still see what your rooms keep besides messages (names, members, tasks, meetings, transcripts).'
  )

// The quiet notices of another device that signed in with the words after this one came in
// the ones not dismissed here: [device]
export function signInsOf(devices, dismissed = {}) {
  const me = devices.find((device) => device.me)
  if (!me) return []
  return devices.filter(
    (device) =>
      !device.me &&
      device.words &&
      device.current &&
      typeof device.since === 'number' &&
      device.since > me.at &&
      !dismissed[device.key + ':' + device.since]
  )
}

// The one-time card of a words device that sees another words device: that device, or null
export function twoWordsOf(devices, dismissed = {}) {
  const me = devices.find((device) => device.me)
  if (!me?.words) return null
  const other = wordsDeviceOf(devices)
  return other && !dismissed[other.key] ? other : null
}

// A device link's state in the dialog or a card: 'live' (it works and waits), 'asked' (a device
// asks: the person decides), 'busy' (accepted, going over), or the end it came to
export function phaseOf(state) {
  if (state === 'open' || state === 'taken') return 'live'
  if (state === 'asked') return 'asked'
  if (state === 'accepting' || state === 'adding') return 'busy'
  return state || 'none'
}
