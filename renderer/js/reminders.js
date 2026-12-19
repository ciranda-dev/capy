// Quiet cards in the sidebar (views/chat/nudges.js) that come after the first run: saving the 24
// words, Lock Capy and Add a device. A person can put each off or turn it away. Where each one
// stands is kept here, in this device's settings, per identity, and nothing of it goes to the
// worker, the account or any peer:
//   nudges: identity key -> { since, devices, words, lock, device }, where `since` is when the
//     path started on this device (a new identity, a restore, a link) and each of words, lock and
//     device is { state: 'new' | 'later' | 'never' | 'done', until, first } (`until`: when a Later
//     is over; `first`: when it was first put off)
//   wordsShown: identity key -> when Settings → Recovery words last showed the words here
// An identity with no record (one from before the cards) gets no card. Pure decisions (nextNudge)
// are kept apart from the settings, for the tests.
import * as settings from './settings.js'

export const DAY = 24 * 60 * 60 * 1000
export const FIRST_LATER = 7 * DAY // the words' first Later
export const LATER = 30 * DAY // every Later after it, and the later cards'
export const SETTLE = 30 * DAY // put off this long, a card lets the next one come
export const QUIET_START = 3 * DAY // the later cards wait this long after the first run
export const KINDS = ['words', 'lock', 'device']

const STATES = new Set(['new', 'later', 'never', 'done'])

const all = (name) => {
  const value = settings.get(name)
  return value && typeof value === 'object' ? value : {}
}

// The identity's record, read as the types it should be, or null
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

// The path starts on this device. words: 'new' (a new identity: the card comes with its first
// room), 'done' (the words were typed here: a restore, Recovery) or null (a linked device, which
// has none). A record that is there already stays as it is
export function start(key, { words = null, now = Date.now() } = {}) {
  if (recordOf(key)) return
  const record = { since: now }
  if (words) record.words = { state: words, until: 0, first: null }
  write(key, record)
}

// A card's state changed: Later (7 days for the words' first, then 30), Don't remind me, done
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

// The account's devices, as the worker last listed them: a second device added while the words
// card is put off brings it back at once (now two devices depend on the one paper)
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

// Settings → Recovery words showed the words here
export function markShown(key, now = Date.now()) {
  if (typeof key !== 'string' || !key) return
  settings.set('wordsShown', { ...all('wordsShown'), [key]: now })
}

export function shownAt(key) {
  return number(all('wordsShown')[key], null)
}

// A log out: the path goes with the words (the same words, typed again, start it as done)
export function forget(key) {
  for (const name of ['nudges', 'wordsShown']) {
    const values = { ...all(name) }
    if (!(key in values)) continue
    delete values[key]
    settings.set(name, values)
  }
}

// Whether the words were never shown here, nor checked, on an identity whose path started here:
// what Log out and Log out and erase warn of
export function neverShown(key, checked) {
  const record = recordOf(key)
  return Boolean(record?.words) && !checked && !shownAt(key)
}

// The card to show now, or null: 'save' or 'check' (the words), 'lock' or 'device'. One at a time,
// in that order, each once the one before is settled. state: { record, now, checked (the three-word
// check passed), shown (the words showed in Settings), linked (no words here), hasRoom, lockSet,
// devices (how many the account has, null until known) }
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
