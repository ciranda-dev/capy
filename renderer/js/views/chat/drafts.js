// What you were writing in each room, kept while the window lives. The window loads again when the worker comes back
// after it stopped (worker-strip.js), and a message sent while the worker was down never reached it: neither may cost
// you what you typed. Each room's draft is kept in sessionStorage as you type (it lives as long as the window, through a
// reload, and is gone when Capy quits), and a message you send stays kept as unsent until the room shows it; the
// composer puts either back. A secure room's is kept in this page's memory only, never in storage. A thread's composer
// keeps its own, one per thread (`thread`, its first message's id).
//
// An update restarts Capy: right before it goes in, the drafts are carried over in localStorage (on this device only, a
// secure room's never), with whose they are and when, and put back as soon as the same identity is here again, the
// carried copy gone at once. One older than an hour or of another identity is dropped unread, and a log out drops every
// draft.
//
// An edit in progress is a draft too, under a key of its own (it never takes the place of what was being written before
// it started, which comes back when the edit ends): { id, n, text } as JSON, the message's id, its edit count then and
// the text in the field
const DRAFT = 'capy:draft:'
const UNSENT = 'capy:unsent:'
const EDIT = 'capy:edit:'
const KINDS = [DRAFT, UNSENT, EDIT]
const MAX = 8192 // characters: past the composer's own limit
const CARRIED = 'capy:drafts-carried'
const CARRY_FOR = 60 * 60 * 1000 // ms: a restart that takes longer drops what it carried
const memory = new Map() // key -> text, for secure rooms

function storage() {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

function lasting() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function isDraftKey(key) {
  return typeof key === 'string' && KINDS.some((kind) => key.startsWith(kind))
}

// The drafts this window keeps (in sessionStorage: never a secure room's), as { key: text }
function kept() {
  const out = {}
  const store = storage()
  for (let i = 0; i < (store?.length || 0); i++) {
    const key = store.key(i)
    if (isDraftKey(key)) out[key] = store.getItem(key)
  }
  return out
}

function put(room, key, text) {
  const value = typeof text === 'string' ? text.slice(0, MAX) : ''
  if (room.secure) {
    if (value) memory.set(key, value)
    else memory.delete(key)
    return
  }
  try {
    if (value) storage()?.setItem(key, value)
    else storage()?.removeItem(key)
  } catch {} // full, or blocked: the draft lives in the composer only
}

function get(room, key) {
  if (room.secure) return memory.get(key) || ''
  try {
    return storage()?.getItem(key) || ''
  } catch {
    return ''
  }
}

// The storage key of a room's (or one of its threads') draft or unsent message
function keyOf(kind, room, thread) {
  return kind + room.id + (thread ? ':' + thread : '')
}

export function saveDraft(room, text, thread = null) {
  if (room?.id) put(room, keyOf(DRAFT, room, thread), text)
}

// A message went to the worker: kept until the room shows it
export function sending(room, text, thread = null) {
  if (!room?.id) return
  put(room, keyOf(UNSENT, room, thread), text)
  put(room, keyOf(DRAFT, room, thread), '')
}

// The room's messages came: a kept unsent one that is among them was sent. Returns its text,
// or null
export function arrived(room, messages, thread = null) {
  if (!room?.id || !Array.isArray(messages)) return null
  const key = keyOf(UNSENT, room, thread)
  const unsent = get(room, key)
  if (!unsent || !messages.some((message) => message?.text === unsent)) return null
  put(room, key, '')
  return unsent
}

// What the composer shows for a room: its draft, or else a message that never got there
export function draftOf(room, thread = null) {
  if (!room?.id) return ''
  return get(room, keyOf(DRAFT, room, thread)) || get(room, keyOf(UNSENT, room, thread))
}

// The edit in progress in a room's composer (or a thread's), as editDraftValue makes it, or
// '' to let it go; and what was kept of it ('' when none)
export function saveEdit(room, value, thread = null) {
  if (room?.id) put(room, keyOf(EDIT, room, thread), value)
}

export function editOf(room, thread = null) {
  return room?.id ? get(room, keyOf(EDIT, room, thread)) : ''
}

// A room gone (left, erased): nothing of it is kept, its threads' included
export function forget(room) {
  if (!room?.id) return
  const mine = (key) =>
    KINDS.some((kind) => key === kind + room.id || key.startsWith(kind + room.id + ':'))
  for (const key of [...memory.keys()]) if (mine(key)) memory.delete(key)
  try {
    const store = storage()
    const keys = Array.from({ length: store?.length || 0 }, (_, i) => store.key(i))
    for (const key of keys) if (key && mine(key)) store.removeItem(key)
  } catch {}
}

// An update is about to restart Capy: what this window keeps goes to localStorage, said to be
// `identity`'s, until the window loads again. True when there was something to carry
export function carry(identity, now = Date.now()) {
  if (typeof identity !== 'string' || identity === '') return false
  try {
    const drafts = kept()
    if (Object.keys(drafts).length === 0) return false
    lasting()?.setItem(CARRIED, JSON.stringify({ identity, at: now, drafts }))
    return true
  } catch {
    return false // full, or blocked: the drafts stay with this window only
  }
}

// The window loaded again and `identity` is here: what an update carried over for it comes back
// (never over something this window has already), and the carried copy goes whatever it held.
// Returns how many came back
export function restoreCarried(identity, now = Date.now()) {
  let carried = null
  try {
    const raw = lasting()?.getItem(CARRIED)
    lasting()?.removeItem(CARRIED)
    carried = raw ? JSON.parse(raw) : null
  } catch {
    return 0
  }
  const fresh =
    carried &&
    typeof carried === 'object' &&
    carried.identity === identity &&
    Number.isFinite(carried.at) &&
    carried.at <= now &&
    now - carried.at <= CARRY_FOR
  if (!fresh || !carried.drafts || typeof carried.drafts !== 'object') return 0
  let count = 0
  for (const [key, text] of Object.entries(carried.drafts)) {
    if (!isDraftKey(key) || typeof text !== 'string' || text === '') continue
    try {
      if (storage()?.getItem(key)) continue
      storage()?.setItem(key, text.slice(0, MAX))
      count++
    } catch {}
  }
  return count
}

// The update didn't go in: the window lives on with its drafts, and nothing is carried
export function dropCarried() {
  try {
    lasting()?.removeItem(CARRIED)
  } catch {}
}

// A log out: nothing anyone was writing stays on this device
export function forgetAll() {
  memory.clear()
  dropCarried()
  try {
    for (const key of Object.keys(kept())) storage().removeItem(key)
  } catch {}
}
