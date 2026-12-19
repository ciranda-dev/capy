// A room's meetings, indexed on this computer so they can be asked about. The room's Search & ask panel and the
// call's Ask tab both need the index up to date before an answer and neither imports the other, so this keeps it.
// The worker hands over the room's pieces, the AI worker embeds the new and changed ones, and the index stays
// here, for this identity only.
import * as bus from './bus.js'
import * as ai from './ai.js'
import { getMe } from './me.js'
import { t } from './i18n.js'
import { report } from './safe.js'
import { accepted } from './model-terms.js'

const indexes = new Map() // room id -> { state: 'indexing' | 'ready' | 'failed', total, calls, error, promise }
const timers = new Map()
const waiters = new Map() // room id -> [{ resolve, reject, timer }], for an answer waiting on its index
// The room's pieces come from the worker in a moment; one that never sends them must not leave
// an answer on "Reading the calls…": after DOCS_MS the answer fails, with Try again. The
// embedding that follows is the AI worker's, and ai.js's watchdog fails it when that goes silent
export const WAIT = { DOCS_MS: 30000 }
const listeners = new Set()
let mounted = false

export function mountIndex() {
  if (mounted) return
  mounted = true
  bus.on('index-docs', ({ roomId, docs }) => {
    if (typeof roomId !== 'string') return
    indexDocs(roomId, Array.isArray(docs) ? docs : [])
  })
}

// fn(roomId) when a room's index changes state
export function onIndexChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// '<identity key>/<room id>': whose index of which room
export function spaceOf(roomId) {
  const me = getMe()
  return me ? me.key + '/' + roomId : null
}

export function indexOf(roomId) {
  return indexes.get(roomId)
}

// Asks the worker for the room's pieces after `delay` ms (a few asks at once make one)
export function scheduleIndex(roomId, delay) {
  clearTimeout(timers.get(roomId))
  timers.set(
    roomId,
    setTimeout(() => {
      timers.delete(roomId)
      bus.send('get-index-docs', { roomId })
    }, delay)
  )
}

function indexDocs(roomId, docs) {
  const space = spaceOf(roomId)
  if (!space) return
  const last = indexes.get(roomId)
  // Indexing downloads Search & ask's model (Google's EmbeddingGemma) the first time, so
  // nothing is indexed until its person accepted the Gemma terms here (js/model-terms.js); the
  // views offer them, and index again once they are
  if (!accepted('gemma')) {
    const entry = {
      state: 'terms',
      total: last?.total ?? 0,
      calls: callsIn(docs),
      promise: Promise.resolve()
    }
    indexes.set(roomId, entry)
    for (const waiter of waiters.get(roomId) || []) {
      clearTimeout(waiter.timer)
      waiter.resolve(settled(entry))
    }
    waiters.delete(roomId)
    changed(roomId)
    return
  }
  const entry = { state: 'indexing', total: last?.total ?? 0, calls: callsIn(docs), promise: null }
  entry.promise = ai
    .index(space, docs)
    .then(({ total }) => {
      entry.state = 'ready'
      entry.total = total
    })
    .catch((err) => {
      entry.state = 'failed'
      entry.error = typeof err?.message === 'string' ? err.message : ''
      entry.stalled = err?.stalled === true
    })
    .finally(() => changed(roomId))
  indexes.set(roomId, entry)
  for (const waiter of waiters.get(roomId) || []) {
    clearTimeout(waiter.timer)
    waiter.resolve(settled(entry))
  }
  waiters.delete(roomId)
  changed(roomId)
}

function changed(roomId) {
  for (const fn of [...listeners]) {
    try {
      fn(roomId)
    } catch (err) {
      report(err)
    }
  }
}

// The index on its way, as an answer waits on it: an AI worker that stopped answering fails the
// answer too (its card offers Try again); any other failure leaves the index as it was, and the
// answer reads that
function settled(entry) {
  return entry.promise.then(() => {
    if (entry.state === 'terms') throw termsError()
    if (entry.state === 'failed' && entry.stalled) throw stalledError(entry.error)
  })
}

// An answer asked for before the model's terms were accepted
export function termsError() {
  const error = new Error(t('Accept the terms of Search & ask’s model to ask about calls.'))
  error.terms = true
  return error
}

function stalledError(message) {
  const error = new Error(message || t('The AI stopped answering.'))
  error.stalled = true
  return error
}

// Once the room's index is up to date: the one on its way, or a new one
export function whenIndexed(roomId) {
  const entry = indexes.get(roomId)
  if (entry && !timers.has(roomId)) return settled(entry)
  return new Promise((resolve, reject) => {
    if (!waiters.has(roomId)) waiters.set(roomId, [])
    const waiter = { resolve, reject, timer: null }
    waiter.timer = setTimeout(() => {
      const list = waiters.get(roomId) || []
      const at = list.indexOf(waiter)
      if (at !== -1) list.splice(at, 1)
      if (list.length === 0) waiters.delete(roomId)
      reject(stalledError(t('The room did not answer')))
    }, WAIT.DOCS_MS)
    waiters.get(roomId).push(waiter)
    if (!timers.has(roomId)) scheduleIndex(roomId, 0)
  })
}

function callsIn(docs) {
  return new Set((Array.isArray(docs) ? docs : []).map((doc) => doc?.meta?.callId)).size
}
