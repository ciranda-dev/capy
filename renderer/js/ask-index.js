import * as bus from './bus.js'
import * as ai from './ai.js'
import { getMe } from './me.js'
import { t } from './i18n.js'
import { report } from './safe.js'
import { accepted } from './model-terms.js'

const indexes = new Map()
const timers = new Map()
const waiters = new Map()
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

export function onIndexChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function spaceOf(roomId) {
  const me = getMe()
  return me ? me.key + '/' + roomId : null
}

export function indexOf(roomId) {
  return indexes.get(roomId)
}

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

function settled(entry) {
  return entry.promise.then(() => {
    if (entry.state === 'terms') throw termsError()
    if (entry.state === 'failed' && entry.stalled) throw stalledError(entry.error)
  })
}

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
  const calls = (Array.isArray(docs) ? docs : []).filter((doc) => !doc?.meta?.messageId)
  return new Set(calls.map((doc) => doc?.meta?.callId)).size
}
