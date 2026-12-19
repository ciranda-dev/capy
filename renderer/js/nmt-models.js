// The translation models on this computer: Mozilla's Bergamot models, one for each way between a language and
// English, which captions in calls and a message's Translate run on. What Settings → Notes & AI's Translation models
// shows and downloads on a click, and what a message says while the model it needs comes. Each model's size and
// whether it's here are the AI worker's (nmt-status: QVAC's registry and the files on disk), never a guess. One
// question to the worker at a time (its nmt-status and nmt-delete answer the same frame), one download at a time (its
// own rule). Nothing downloads by itself here.
import * as ai from './ai.js'
import { attempt, numberOf, textOf } from './safe.js'
import { pairOf } from './translate-model.js'

const known = new Map() // model -> { size, cached }, as the worker last said
let coming = null // { model, percentage, downloaded, total } while one downloads
const failed = new Map() // model -> the reason its last download stopped
const listeners = new Set()
const loadedListeners = new Set()
let line = Promise.resolve() // the questions to the worker, one after the other
let watching = false

// { size, cached } as the worker said it, or null while it hasn't (or the registry has no such
// model)
export function statusOf(model) {
  return known.get(model) || null
}

// The download on its way, or null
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

// fn(model): a model is on this computer now (a message waiting on it translates)
export function onLoaded(fn) {
  loadedListeners.add(fn)
  return () => loadedListeners.delete(fn)
}

function changed() {
  for (const fn of [...listeners]) attempt(() => fn())
}

// What the worker says of its models: only what has the shape of an answer is kept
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

// Asks the worker about `models` (their sizes and whether they're here). Resolves once it said;
// a model the registry doesn't have stays unknown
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

// A click on Download (or Try again): resolves once it is here, or with its reason (a cancel
// says nothing)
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
    await check([model]).catch(() => {}) // its size on disk, as the worker reads it now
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

// A click on Remove: the worker takes it off this computer and says what is left of it
export function remove(model) {
  if (!pairOf(model) || coming?.model === model) return Promise.resolve()
  return queued(async () => {
    keep(await ai.deleteNmt(model))
    changed()
  })
}
