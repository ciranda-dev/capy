// sessionStorage survives the reload after a worker restart; a secure room's drafts stay in memory
const DRAFT = 'capy:draft:'
const UNSENT = 'capy:unsent:'
const EDIT = 'capy:edit:'
const KINDS = [DRAFT, UNSENT, EDIT]
const MAX = 8192
const CARRIED = 'capy:drafts-carried'
const CARRY_FOR = 60 * 60 * 1000
const memory = new Map()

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
  } catch {}
}

function get(room, key) {
  if (room.secure) return memory.get(key) || ''
  try {
    return storage()?.getItem(key) || ''
  } catch {
    return ''
  }
}

function keyOf(kind, room, thread) {
  return kind + room.id + (thread ? ':' + thread : '')
}

export function saveDraft(room, text, thread = null) {
  if (room?.id) put(room, keyOf(DRAFT, room, thread), text)
}

export function sending(room, text, thread = null) {
  if (!room?.id) return
  put(room, keyOf(UNSENT, room, thread), text)
  put(room, keyOf(DRAFT, room, thread), '')
}

export function arrived(room, messages, thread = null) {
  if (!room?.id || !Array.isArray(messages)) return null
  const key = keyOf(UNSENT, room, thread)
  const unsent = get(room, key)
  if (!unsent || !messages.some((message) => message?.text === unsent)) return null
  put(room, key, '')
  return unsent
}

export function draftOf(room, thread = null) {
  if (!room?.id) return ''
  return get(room, keyOf(DRAFT, room, thread)) || get(room, keyOf(UNSENT, room, thread))
}

export function saveEdit(room, value, thread = null) {
  if (room?.id) put(room, keyOf(EDIT, room, thread), value)
}

export function editOf(room, thread = null) {
  return room?.id ? get(room, keyOf(EDIT, room, thread)) : ''
}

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

export function carry(identity, now = Date.now()) {
  if (typeof identity !== 'string' || identity === '') return false
  try {
    const drafts = kept()
    if (Object.keys(drafts).length === 0) return false
    lasting()?.setItem(CARRIED, JSON.stringify({ identity, at: now, drafts }))
    return true
  } catch {
    return false
  }
}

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

export function dropCarried() {
  try {
    lasting()?.removeItem(CARRIED)
  } catch {}
}

export function forgetAll() {
  memory.clear()
  dropCarried()
  try {
    for (const key of Object.keys(kept())) storage().removeItem(key)
  } catch {}
}
