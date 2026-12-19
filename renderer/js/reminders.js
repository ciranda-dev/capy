import * as settings from './settings.js'

export const DAY = 24 * 60 * 60 * 1000
export const FIRST_LATER = 7 * DAY
export const LATER = 30 * DAY
export const SETTLE = 30 * DAY
export const QUIET_START = 3 * DAY
export const KINDS = ['words', 'lock', 'device']

const STATES = new Set(['new', 'later', 'never', 'done'])

const all = (name) => {
  const value = settings.get(name)
  return value && typeof value === 'object' ? value : {}
}

export function recordOf(key) {
  if (typeof key !== 'string' || !key) return null
  const raw = all('nudges')[key]
  if (!raw || typeof raw !== 'object') return null
  const record = { since: number(raw.since), devices: number(raw.devices, null) }
  for (const kind of KINDS) {
    const entry = raw[kind]
    if (!entry || typeof entry !== 'object' || !STATES.has(entry.state)) continue
    record[kind] = {
      state: entry.state,
      until: number(entry.until),
      first: number(entry.first, null)
    }
  }
  return record
}

function write(key, record) {
  if (typeof key !== 'string' || !key) return
  settings.set('nudges', { ...all('nudges'), [key]: record })
}

export function start(key, { words = null, now = Date.now() } = {}) {
  if (recordOf(key)) return
  const record = { since: now }
  if (words) record.words = { state: words, until: 0, first: null }
  write(key, record)
}

export function putOff(key, kind, now = Date.now()) {
  const record = recordOf(key)
  if (!record) return
  const before = record[kind]
  const again = Boolean(before?.first)
  const wait = kind === 'words' && !again ? FIRST_LATER : LATER
  write(key, {
    ...record,
    [kind]: { state: 'later', until: now + wait, first: again ? before.first : now }
  })
}

export function turnAway(key, kind) {
  settle(key, kind, 'never')
}

export function settle(key, kind, state = 'done') {
  const record = recordOf(key)
  if (!record) return
  write(key, { ...record, [kind]: { ...(record[kind] || { until: 0, first: null }), state } })
}

export function sawDevices(key, count, now = Date.now()) {
  const record = recordOf(key)
  if (!record || !Number.isFinite(count) || count < 1) return
  if (record.devices === count) return
  const next = { ...record, devices: count }
  if (record.devices === 1 && count >= 2 && record.words?.state === 'later') {
    next.words = { ...record.words, until: now }
  }
  write(key, next)
}

export function markShown(key, now = Date.now()) {
  if (typeof key !== 'string' || !key) return
  settings.set('wordsShown', { ...all('wordsShown'), [key]: now })
}

export function shownAt(key) {
  return number(all('wordsShown')[key], null)
}

export function forget(key) {
  for (const name of ['nudges', 'wordsShown']) {
    const values = { ...all(name) }
    if (!(key in values)) continue
    delete values[key]
    settings.set(name, values)
  }
}

export function neverShown(key, checked) {
  const record = recordOf(key)
  return Boolean(record?.words) && !checked && !shownAt(key)
}

export function nextNudge({
  record,
  now,
  checked = false,
  shown = false,
  linked = false,
  hasRoom = false,
  lockSet = false,
  devices = null
}) {
  if (!record) return null
  const words = record.words
  if (words && !linked && !checked) {
    if (words.state === 'new') return hasRoom ? (shown ? 'check' : 'save') : null
    if (words.state === 'later' && now >= words.until) return shown ? 'check' : 'save'
    if (!settled(words, now)) return null
  }
  if (!(now >= record.since + QUIET_START)) return null
  if (!lockSet) {
    const lock = record.lock || { state: 'new' }
    const due = dueOf(lock, now)
    if (due) return 'lock'
    if (!settled(lock, now)) return null
  }
  if (!linked && devices === 1) {
    const device = record.device || { state: 'new' }
    if (dueOf(device, now)) return 'device'
  }
  return null
}

function dueOf(entry, now) {
  return entry.state === 'new' || (entry.state === 'later' && now >= entry.until)
}

function settled(entry, now) {
  if (entry.state === 'done' || entry.state === 'never') return true
  return entry.state === 'later' && Number.isFinite(entry.first) && now - entry.first >= SETTLE
}

function number(value, fallback = 0) {
  return Number.isFinite(value) && value >= 0 ? value : fallback
}
