import * as settings from './settings.js'
import { t } from './i18n.js'
import { createStrain } from './media/adapt.js'
import { attempt } from './safe.js'
import {
  MODELS,
  KEYS,
  ROOM,
  knows,
  fitsOf,
  tooBig,
  countsOf,
  kindStatus,
  int16ToBase64,
  sizeOf,
  LANGUAGES,
  CAPTION_LANGUAGES,
  BUSY_OF
} from './ai-models.js'
import { picked, used, ready, modelOf, modelIds } from './ai-picked.js'

export { MODELS, KEYS, ROOM, knows, sizeOf, tooBig, LANGUAGES, CAPTION_LANGUAGES }
export {
  downloaded,
  picked,
  used,
  hasModel,
  noModel,
  ready,
  modelOf,
  fitOf,
  modelIds,
  roomFits,
  roomDownload,
  inCallWeight
} from './ai-picked.js'

const bridge = window.bridge

const decoder = new TextDecoder('utf-8')

export const WORKER = '/workers/qvac.js'

export function assessFit(ids) {
  send({ t: 'fit', models: listOfIds(ids) })
}

export async function checkFit(id, ids) {
  const request = 'fit:' + ++nextId
  const answer = await ask(request, {
    t: 'fit',
    id: request,
    models: listOfIds(ids),
    ask: [String(id)]
  })
  return { held: answer?.held === true }
}

function listOfIds(ids) {
  return (Array.isArray(ids) ? ids : []).slice(0, 16)
}

let fitsAsked = -Infinity

export function keepFitsFresh(now = performance.now()) {
  if (now - fitsAsked < 60000) return
  fitsAsked = now
  assessFit(modelIds())
}

let started = false

let nextId = 0

const waiting = new Map()

const loads = new Map()

const progressListeners = new Set()

const statusListeners = new Set()

let lastStatus = null

let lastSpeech = null

const speechListeners = new Set()

let configured = { asr: null, llm: null }

export const WATCH = { QUIET_MS: 30000, PROBE_MS: 30000, EVERY_MS: 5000 }

let lastHeard = performance.now()

let probedAt = 0

let watchTimer = null

let stalled = false

const stallListeners = new Set()

function start() {
  if (started) return
  started = true
  bridge.startWorker(WORKER)
  const offIpc = bridge.onWorkerIPC(WORKER, (data) => {
    heard()
    attempt(() => onmessage(decoder.decode(data)))
  })
  const offErr = bridge.onWorkerStderr(WORKER, (data) => {
    heard()
    console.log('ai worker stderr:', decoder.decode(data))
  })
  const offExit = bridge.onWorkerExit(WORKER, (code) => {
    console.log('AI worker exited with code', code)
    started = false
    offIpc()
    offErr()
    offExit()
    for (const { reject } of waiting.values()) reject(new Error(t('The AI worker stopped')))
    waiting.clear()
    busyIds.clear()
    busyChanged()
    loads.clear()
    watch()
  })
  configure()
}

function send(message) {
  start()
  return bridge.writeWorkerIPC(WORKER, JSON.stringify(message))
}

function configure(ids = {}) {
  const asr = ids.asr || modelOf('asr').id
  const llm = ids.llm || modelOf('llm').id
  configured = { asr, llm }
  send({
    t: 'config',
    asr: { model: asr, language: settings.get('speechLanguage') },
    llm: { model: llm, ctxSize: 8192 }
  })
}

function modelFor(kind) {
  if (loads.has(kind)) return configured[kind]
  return modelOf(kind).id
}

for (const key of ['asrModel', 'speechLanguage', 'llmModel']) {
  settings.onChange(key, () => {
    if (!started) return
    configure()
    status().catch(() => {})
  })
}

function onmessage(text) {
  let message
  try {
    message = JSON.parse(text)
  } catch {
    return
  }
  if (message === null || typeof message !== 'object') return
  switch (message.t) {
    case 'progress':
      for (const fn of [...progressListeners]) {
        attempt(() =>
          fn({
            kind: message.kind,
            percentage: message.percentage,
            downloaded: message.downloaded,
            total: message.total
          })
        )
      }
      break
    case 'waiting':
      for (const fn of [...progressListeners]) {
        attempt(() => fn({ kind: message.kind, waiting: true }))
      }
      break
    case 'resumed':
      for (const fn of [...progressListeners]) {
        attempt(() => fn({ kind: message.kind, waiting: false }))
      }
      break
    case 'loaded':
    case 'unloaded':
      settle('load:' + message.kind, message)
      settle('unload:' + message.kind, message)
      status().catch(() => {})
      if (message.kind === 'tts') speechStatus().catch(() => {})
      break
    case 'status':
      lastStatus = {
        asr: kindStatus(message.asr),
        llm: kindStatus(message.llm),
        embed: kindStatus(message.embed),
        ocr: kindStatus(message.ocr),
        memory: Number.isFinite(message.memory) && message.memory > 0 ? message.memory : null,
        fit: fitsOf(message.fit)
      }
      settle('status', lastStatus)
      attempt(keepPick)
      if (configured.asr !== modelFor('asr') || configured.llm !== modelFor('llm')) {
        configure({ asr: modelFor('asr'), llm: modelFor('llm') })
      }
      for (const fn of [...statusListeners]) attempt(() => fn(lastStatus))
      break
    case 'transcript':
    case 'minutes':
    case 'detected':
    case 'translated':
    case 'board':
    case 'indexed':
    case 'prepared':
    case 'missed-written':
    case 'follow-up-drafted':
    case 'checkin-drafted':
    case 'week-summarized':
    case 'answer':
    case 'caught-up':
    case 'catchup-primed':
    case 'message-translated':
    case 'live-summary':
    case 'chapters':
    case 'my-minutes':
    case 'my-notes-expanded':
    case 'room-voices':
    case 'similar':
    case 'related':
    case 'fitted':
    case 'photo-fit':
    case 'photo-edited':
    case 'photo-deleted':
    case 'image-read':
      settle(message.id, message)
      break
    case 'photo-step':
      attempt(() => waiting.get(message.id)?.onProgress?.(message.step, message.total))
      break
    case 'spoken':
      settle(message.id, message)
      break
    case 'speech':
      attempt(() => waiting.get(message.id)?.onDelta?.(message))
      break
    case 'speech-status':
      lastSpeech = {
        cached: message.cached === true,
        size: Number.isFinite(message.size) && message.size > 0 ? message.size : null,
        fit: fitsOf({ voice: message.fit }).voice ?? null
      }
      settings.set('readAloudHere', lastSpeech.cached)
      settle('speech-status', lastSpeech)
      settle('speech-delete', lastSpeech)
      for (const fn of [...speechListeners]) attempt(() => fn(lastSpeech))
      break
    case 'nmt-status':
      settle('nmt-status', message)
      break
    case 'answer-delta':
      attempt(() => waiting.get(message.id)?.onDelta?.(message.text))
      break
    case 'minutes-progress':
    case 'detect-progress':
    case 'ambient-progress':
    case 'my-notes-progress':
      attempt(() => waiting.get(message.id)?.onProgress?.(message.percentage, countsOf(message)))
      break
    case 'error':
      if (message.id !== undefined) fail(message.id, message.message, message.cancelled, message)
      else if (message.kind === 'nmt' && deletingNmt !== null && message.model === deletingNmt) {
        fail('nmt-status', message.message)
      } else if (message.kind === 'tts' && message.request !== 'speech-load') {
        fail(
          message.request === 'speech-delete' ? 'speech-delete' : 'speech-status',
          message.message
        )
      } else if (message.kind) {
        fail('load:' + message.kind, message.message, message.cancelled)
        fail('unload:' + message.kind, message.message, message.cancelled)
      } else console.error('ai worker:', message.message)
      break
  }
}

function settle(id, value) {
  const entry = waiting.get(id)
  if (!entry) return
  waiting.delete(id)
  done(id)
  watch()
  entry.resolve(value)
}

function heard() {
  lastHeard = performance.now()
  probedAt = 0
  if (!stalled) return
  stalled = false
  for (const fn of [...stallListeners]) attempt(() => fn(false))
}

function jobsWaiting() {
  return waiting.size > 0
}

function watch() {
  if (jobsWaiting()) {
    if (watchTimer === null) watchTimer = setInterval(check, WATCH.EVERY_MS)
  } else if (watchTimer !== null) {
    clearInterval(watchTimer)
    watchTimer = null
    probedAt = 0
  }
}

function check() {
  if (!jobsWaiting()) return watch()
  const now = performance.now()
  if (now - lastHeard < WATCH.QUIET_MS) return
  if (!probedAt) {
    probedAt = now
    send({ t: 'status' })
    return
  }
  if (now - probedAt < WATCH.PROBE_MS) return
  probedAt = 0
  lastHeard = now
  stalled = true
  for (const fn of [...stallListeners]) attempt(() => fn(true))
  for (const [id, entry] of [...waiting]) {
    waiting.delete(id)
    done(id)
    const error = new Error(t('The AI stopped answering.'))
    error.stalled = true
    entry.reject(error)
  }
  loads.clear()
  watch()
}

export function isStalled() {
  return stalled
}

export function onStall(fn) {
  stallListeners.add(fn)
  return () => stallListeners.delete(fn)
}

function fail(id, message, cancelled = false, frame = null) {
  const entry = waiting.get(id)
  if (!entry) return
  waiting.delete(id)
  done(id)
  watch()
  const error = new Error(message)
  if (cancelled) error.cancelled = true
  if (typeof frame?.code === 'string') error.code = frame.code
  if (Array.isArray(frame?.models)) {
    error.models = frame.models.filter((model) => typeof model === 'string').slice(0, 4)
  }
  entry.reject(error)
}

const busyIds = new Map()

const busyListeners = new Set()

let busyLast = ''

export function busy() {
  const out = { asr: false, llm: false, nmt: false }
  for (const kind of busyIds.values()) out[kind] = true
  return out
}

export function onBusy(fn) {
  busyListeners.add(fn)
  return () => busyListeners.delete(fn)
}

function busyChanged() {
  const now = busy()
  const key = JSON.stringify(now)
  if (key === busyLast) return
  busyLast = key
  for (const fn of [...busyListeners]) attempt(() => fn(now))
}

function done(id) {
  if (busyIds.delete(id)) busyChanged()
}

const strain = createStrain()

export function noteCall(reading) {
  strain.note(reading, performance.now())
}

export function strained() {
  return strain.strained(performance.now())
}

export function resetStrain() {
  strain.reset()
}

function ask(id, message, onProgress, onDelta) {
  return new Promise((resolve, reject) => {
    if (!jobsWaiting()) lastHeard = performance.now()
    waiting.set(id, { resolve, reject, onProgress, onDelta })
    const kind = BUSY_OF[message.t]
    if (kind) {
      busyIds.set(id, kind)
      busyChanged()
    }
    watch()
    send(message)
  })
}

export function status() {
  if (waiting.has('status')) return waiting.get('status').promise
  const promise = ask('status', { t: 'status' })
  waiting.get('status').promise = promise
  return promise
}

export function lastKnownStatus() {
  return lastStatus
}

function keepPick() {
  for (const kind of ['asr', 'llm']) {
    const list = MODELS[kind] || []
    const stored = settings.get(KEYS[kind])
    if (stored && list.some((model) => model.id === stored)) continue
    const model = picked(kind)
    if (model) settings.set(KEYS[kind], model.id)
  }
}

function noModelError() {
  const error = new Error(t('No model on this computer'))
  error.noModel = true
  return error
}

export async function load(kind) {
  if (!(await ready(kind))) throw noModelError()
  return loadNow(kind)
}

function loadNow(kind) {
  if (loads.has(kind)) return loads.get(kind)
  const promise = ask('load:' + kind, { t: 'load', kind }).finally(() => loads.delete(kind))
  loads.set(kind, promise)
  return promise
}

export async function download(kind, id) {
  const model = (MODELS[kind] || []).find((entry) => entry.id === id)
  if (!model) throw new Error(t('Capy does not offer that model'))
  configure({ [kind]: model.id })
  try {
    await loadNow(kind)
  } finally {
    configure({ [kind]: (used(kind) || model).id })
  }
}

export function unload(kind) {
  if (!started) return Promise.resolve()
  return ask('unload:' + kind, { t: 'unload', kind })
}

export function cancelLoad(kind) {
  send({ t: 'cancel-load', kind })
}

export async function remove(kind) {
  const model = picked(kind)
  if (model) configure({ [kind]: model.id })
  send({ t: 'delete', kind })
  return await status()
}

export async function transcribe(
  pcm,
  { language = settings.get('speechLanguage'), terms = [] } = {}
) {
  const id = 'asr:' + ++nextId
  if (!(await ready('asr'))) throw noModelError()
  return ask(id, { t: 'transcribe', id, pcm: int16ToBase64(pcm), language, terms })
}

export async function writeMinutes(
  transcript,
  people,
  { onProgress, agenda = [], space, callId, job } = {}
) {
  const id = 'llm:' + ++nextId
  if (job) job.cancel = () => send({ t: 'cancel', id })
  if (!(await ready('llm'))) throw noModelError()
  const message = { t: 'minutes', id, transcript, people, agenda }
  message.language = settings.get('speechLanguage')
  if (space && callId) Object.assign(message, { space, callId })
  return ask(id, message, onProgress)
}

export async function myMinutes(space, callId) {
  const id = 'mine:' + ++nextId
  const { kept } = await ask(id, { t: 'my-minutes', id, space, callId })
  return kept || null
}

export function hearRoom(space, callId, atMs, pcm) {
  return send({ t: 'room-audio', space, callId, atMs, pcm: int16ToBase64(pcm) })
}

export function roomVoices(space, callId) {
  const id = 'room:' + ++nextId
  return {
    promise: ask(id, { t: 'room-voices', id, space, callId }),
    cancel: () => send({ t: 'cancel', id })
  }
}

export function dropRoom(space, callId) {
  send({ t: 'room-drop', space, callId })
}

export function translate(text, { from = '', to }) {
  const id = 'nmt:' + ++nextId
  return ask(id, { t: 'translate', id, text, from, to })
}

export async function boardThemes(notes) {
  const id = 'llm:' + ++nextId
  if (!(await ready('llm'))) throw noModelError()
  return ask(id, { t: 'board', id, task: 'themes', notes })
}

export async function boardMindmap(transcript) {
  const id = 'llm:' + ++nextId
  if (!(await ready('llm'))) throw noModelError()
  return ask(id, { t: 'board', id, task: 'mindmap', transcript })
}

export async function readText(image) {
  const id = 'ocr:' + ++nextId
  const { text } = await ask(id, { t: 'read-image', id, image })
  return typeof text === 'string' ? text : ''
}

export function index(space, docs) {
  const id = 'index:' + ++nextId
  return ask(id, { t: 'index', id, space, docs })
}

export function hasEmbedModel() {
  return lastKnownStatus()?.embed?.cached === true
}

export async function similar(texts, groups) {
  const id = 'similar:' + ++nextId
  const { pairs } = await ask(id, { t: 'similar', id, texts, groups })
  return (Array.isArray(pairs) ? pairs : []).filter(
    (pair) =>
      Number.isInteger(pair?.a) &&
      Number.isInteger(pair?.b) &&
      pair.a >= 0 &&
      pair.b < texts.length &&
      pair.a !== pair.b
  )
}

export async function related(texts) {
  const id = 'related:' + ++nextId
  const { matches } = await ask(id, { t: 'related', id, texts })
  return (Array.isArray(matches) ? matches : []).filter(
    (match) => Number.isInteger(match?.i) && match.i >= 0 && match.i < texts.length - 1
  )
}

export function askMeetings(space, question, { onDelta, exclude, today } = {}) {
  const id = 'ask:' + ++nextId
  const message = { t: 'ask', id, space, question }
  if (exclude?.length) message.exclude = exclude
  if (today) message.today = today
  const promise = ask(id, message, null, onDelta)
  return { promise, cancel: () => send({ t: 'cancel', id }) }
}

export function detect(kind, payload, { onProgress } = {}) {
  const id = 'detect:' + ++nextId
  const promise = (async () => {
    if (!(await ready('llm'))) throw noModelError()
    return ask(id, { t: 'detect', id, kind, ...payload }, onProgress)
  })()
  return { promise, cancel: () => send({ t: 'cancel', id }) }
}

export function expandMyNotes(notes, transcript, people, { onProgress } = {}) {
  const id = 'mine-ai:' + ++nextId
  const promise = (async () => {
    if (!(await ready('llm'))) throw noModelError()
    const language = settings.get('speechLanguage')
    return ask(id, { t: 'my-notes-expand', id, notes, transcript, people, language }, onProgress)
  })()
  return { promise, cancel: () => send({ t: 'cancel', id }) }
}

async function llmJob(prefix, message) {
  const id = prefix + ':' + ++nextId
  if (!(await ready('llm'))) throw noModelError()
  return ask(id, { ...message, id, language: settings.get('speechLanguage') })
}

export function prepareSummary(facts) {
  return llmJob('prepare', { t: 'prepare', facts })
}

export function writeMissed(facts) {
  return llmJob('missed', { t: 'missed', facts })
}

export function draftFollowUp(facts) {
  return followJob('follow-up', { t: 'follow-up', facts })
}

export function draftCheckin(lines) {
  return llmJob('draft', { t: 'checkin-draft', lines })
}

export function summarizeWeek(days) {
  return llmJob('week', { t: 'week-summary', days })
}

function followJob(prefix, message, { cached = false, onProgress } = {}) {
  const id = prefix + ':' + ++nextId
  const promise = (async () => {
    if (!cached && !(await ready('llm'))) throw noModelError()
    return ask(
      id,
      { ...message, t: message.t, id, language: settings.get('speechLanguage') },
      onProgress
    )
  })()
  return { promise, cancel: () => send({ t: 'cancel', id }) }
}

export function catchUp(transcript, people, options = {}) {
  const message = { t: 'catchup', transcript, people }
  if (typeof options.callId === 'string') message.callId = options.callId
  return followJob('catchup', message, options)
}

export function readAhead(callId, transcript, people, { secure } = {}) {
  return followJob('prime', {
    t: 'catchup-prime',
    callId,
    transcript,
    people,
    secure: secure !== false
  })
}

export function dropReadAhead(callId) {
  if (!started) return
  send({ t: 'catchup-drop', ...(typeof callId === 'string' && { callId }) })
}

export function translateMessage(text, { to, from = '', secure, mentions = [] } = {}) {
  const id = 'tmsg:' + ++nextId
  const message = { t: 'translate-message', id, text, to, secure: secure !== false }
  if (from) message.from = from
  const ranges = (Array.isArray(mentions) ? mentions : [])
    .filter((mention) => Number.isInteger(mention?.start) && Number.isInteger(mention?.end))
    .map(({ start, end }) => ({ start, end }))
  if (ranges.length > 0) message.mentions = ranges
  return { promise: ask(id, message), cancel: () => send({ t: 'cancel', id }) }
}

export function nmtStatus(models) {
  return ask('nmt-status', { t: 'nmt-status', models })
}

export function downloadNmt(model) {
  return ask('load:nmt', { t: 'nmt-load', model })
}

export function cancelNmt() {
  send({ t: 'cancel-load', kind: 'nmt' })
}

let deletingNmt = null

export function deleteNmt(model) {
  deletingNmt = model
  return ask('nmt-status', { t: 'nmt-delete', model }).finally(() => {
    if (deletingNmt === model) deletingNmt = null
  })
}

export function speechStatus({ fit = false } = {}) {
  if (waiting.has('speech-status')) return waiting.get('speech-status').promise
  const promise = ask('speech-status', { t: 'speech-status', fit })
  waiting.get('speech-status').promise = promise
  return promise
}

export function lastSpeechStatus() {
  return lastSpeech
}

export function onSpeech(fn) {
  speechListeners.add(fn)
  return () => speechListeners.delete(fn)
}

export function downloadSpeech() {
  return ask('load:tts', { t: 'speech-load' })
}

export function cancelSpeechDownload() {
  send({ t: 'cancel-load', kind: 'tts' })
}

export function deleteSpeech() {
  return ask('speech-delete', { t: 'speech-delete' })
}

export function speak(
  text,
  { language = 'auto', fallback = '', voices = {}, secure, onChunk } = {}
) {
  const id = 'speak:' + ++nextId
  const message = { t: 'speak', id, text, language, fallback, voices, secure: secure !== false }
  return { promise: ask(id, message, null, onChunk), cancel: () => send({ t: 'cancel', id }) }
}

export function liveSummary(transcript, people, options) {
  return followJob('live', { t: 'live', transcript, people }, options)
}

export function chapters(space, callId, transcript, { mode = '', onProgress } = {}) {
  const message = { t: 'chapters', space, callId, transcript, mode }
  return followJob('chapters', message, { cached: mode === 'cached', onProgress })
}

export function photoFit() {
  if (waiting.has('photo-fit')) return waiting.get('photo-fit').promise
  const promise = ask('photo-fit', { t: 'photo-fit', id: 'photo-fit' })
  waiting.get('photo-fit').promise = promise
  return promise
}

export function editPhoto(photo, instruction, { onStep } = {}) {
  const id = 'photo:' + ++nextId
  const promise = ask(id, { t: 'photo-edit', id, photo, instruction }, onStep)
  return { promise, cancel: () => send({ t: 'cancel', id }) }
}

export function removePhotoModel() {
  const id = 'photo-delete:' + ++nextId
  return ask(id, { t: 'photo-delete', id })
}

export function onProgress(fn) {
  progressListeners.add(fn)
  return () => progressListeners.delete(fn)
}

export function onStatus(fn) {
  statusListeners.add(fn)
  return () => statusListeners.delete(fn)
}
