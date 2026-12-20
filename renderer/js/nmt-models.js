import * as ai from './ai.js'
import { attempt, numberOf, textOf } from './safe.js'
import { pairOf } from './translate-model.js'

const known = new Map()
let coming = null
const failed = new Map()
const listeners = new Set()
const loadedListeners = new Set()
let line = Promise.resolve()
let watching = false

export function statusOf(model) {
  return known.get(model) || null
}

export function here() {
  return [...known].filter(([, status]) => status.cached).map(([model]) => model)
}

export function downloading() {
  return coming
}

export function failureOf(model) {
  return failed.get(model) || ''
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function onLoaded(fn) {
  loadedListeners.add(fn)
  return () => loadedListeners.delete(fn)
}

function changed() {
  for (const fn of [...listeners]) attempt(() => fn())
}

function keep(answer) {
  const models = answer?.models
  if (!models || typeof models !== 'object') return
  for (const [name, value] of Object.entries(models)) {
    if (!pairOf(name) || !value || typeof value !== 'object') continue
    known.set(name, { size: numberOf(value.size, 0), cached: value.cached === true })
  }
}

function queued(ask) {
  const run = line.then(ask, ask)
  line = run.catch(() => {})
  return run
}

export function check(models) {
  const names = (Array.isArray(models) ? models : []).filter((name) => pairOf(name)).slice(0, 256)
  if (names.length === 0) return Promise.resolve()
  return queued(async () => {
    keep(await ai.nmtStatus(names))
    changed()
  })
}

function watchProgress() {
  if (watching) return
  watching = true
  ai.onProgress((event) => {
    if (event?.kind !== 'nmt' || !coming) return
    const percentage = numberOf(event.percentage, null)
    if (percentage === null) return
    coming = {
      ...coming,
      percentage: Math.min(100, Math.max(0, percentage)),
      downloaded: numberOf(event.downloaded, 0),
      total: numberOf(event.total, 0)
    }
    changed()
  })
}

export async function download(model) {
  if (!pairOf(model) || coming) return
  watchProgress()
  failed.delete(model)
  coming = { model, percentage: 0, downloaded: 0, total: 0 }
  changed()
  try {
    await ai.downloadNmt(model)
    known.set(model, { size: known.get(model)?.size || 0, cached: true })
    coming = null
    changed()
    for (const fn of [...loadedListeners]) attempt(() => fn(model))
    await check([model]).catch(() => {})
  } catch (err) {
    coming = null
    if (!err?.cancelled) {
      failed.set(model, textOf(err?.message, 300) || 'Something went wrong. Try again.')
    }
    changed()
  }
}

export function cancel() {
  if (coming) ai.cancelNmt()
}

export function remove(model) {
  if (!pairOf(model) || coming?.model === model) return Promise.resolve()
  return queued(async () => {
    keep(await ai.deleteNmt(model))
    changed()
  })
}
