// The window's client for the AI worker (workers/qvac.js): one JSON object per frame, `t` the tag
import * as settings from './settings.js'
import { t } from './i18n.js'
import { createStrain } from './media/adapt.js'
import { attempt } from './safe.js'
import {
  MODELS,
  KEYS,
  knows,
  fitsOf,
  tooBig,
  countsOf,
  kindStatus,
  int16ToBase64,
  sizeOf,
  LANGUAGES,
  CAPTION_LANGUAGES
} from './ai-models.js'

export { MODELS, KEYS, knows, sizeOf, tooBig, LANGUAGES, CAPTION_LANGUAGES }

const bridge = window.bridge

const decoder = new TextDecoder('utf-8')

export const WORKER = '/workers/qvac.js'

export function downloaded(kind) {
  const list = lastKnownStatus()?.[kind]?.downloaded
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []
}

// the one picked when it is here, else the default when here, else the first here, else null
export function picked(kind) {
  const list = MODELS[kind] || []
  const here = downloaded(kind)
  const stored = settings.get(KEYS[kind])
  const kept = list.find((model) => model.id === stored && here.includes(model.id))
  if (kept) return kept
  const byDefault = list.find((model) => model.default && here.includes(model.id))
  if (byDefault) return byDefault
  return list.find((model) => here.includes(model.id)) || null
}

// a person who speaks a language the picked transcription model doesn't know is kept on a Whisper
export function used(kind) {
  const model = picked(kind)
  if (kind !== 'asr' || knows(model, settings.get('speechLanguage'))) return model
  const here = downloaded(kind)
  const whispers = MODELS.asr.filter((entry) => !entry.languages && here.includes(entry.id))
  return whispers.find((entry) => entry.default) || whispers[0] || model
}

export function hasModel(kind) {
  return !!picked(kind)
}

// false while we don't know yet: the status may not have come
export function noModel(kind) {
  return !!lastKnownStatus() && !hasModel(kind)
}

export async function ready(kind) {
  if (hasModel(kind)) return true
  if (lastKnownStatus()) return false // we know: there is none here
  try {
    await status()
  } catch {}
  return hasModel(kind)
}

// the worker needs a name, and it only downloads a model when something asks it to
export function modelOf(kind) {
  const list = MODELS[kind]
  const id = settings.get(KEYS[kind])
  return (
    used(kind) ||
    list.find((model) => model.id === id) ||
    list.find((model) => model.default) ||
    list[0]
  )
}

// QVAC's fitter's answer: { verdict, need, needs, free, beside, counted?, why? }, or null before it
export function fitOf(id) {
  return lastStatus?.fit?.[id] ?? null
}

// QVAC is asked by itself only about the models on this computer, whose files it reads
export function assessFit(ids) {
  send({ t: 'fit', models: listOfIds(ids) })
}

// resolves once the check is over, with { held: true } when a model Capy holds kept it from being asked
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

export function modelIds() {
  return [...MODELS.asr, ...MODELS.llm].map((model) => model.id)
}

// at most once a minute: the worker answers from the last 10 minutes, and measures again only older
let fitsAsked = 0

export function keepFitsFresh(now = Date.now()) {
  if (now - fitsAsked < 60000) return
  fitsAsked = now
  assessFit(modelIds())
}

// 'beside', 'free' or 'half' when the minutes model may be too heavy for a call; null: it runs
export function inCallWeight(model = picked('llm')) {
  if (!model) return null
  const fit = fitOf(model.id)
  if (fit && fit.verdict !== 'unknown') {
    if (fit.verdict === 'too-large') return 'free'
    return fit.verdict === 'tight' && fit.beside === 'asr' ? 'beside' : null
  }
  return tooBig(model, lastStatus?.memory) ? 'half' : null
}

let started = false

let nextId = 0

const waiting = new Map() // request id -> { resolve, reject, onProgress }

const loads = new Map() // kind -> Promise while it loads

const progressListeners = new Set()

const statusListeners = new Set()

let lastStatus = null

let configured = { asr: null, llm: null } // the models the worker was last given

// A silent worker, not a long job, fails what waits with 'The AI stopped answering.' (`stalled`)
export const WATCH = { QUIET_MS: 30000, PROBE_MS: 30000, EVERY_MS: 5000 }

let lastHeard = Date.now()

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
  // llama.cpp and whisper.cpp print diagnostics to stderr that nothing silences: logged, not errors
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

// `ids` names a kind's model, for the download of one that isn't the one in use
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

// the model coming has to stay in the config until it is here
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
  if (message === null || typeof message !== 'object') return // a frame of no shape this knows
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
      break
    case 'status':
      lastStatus = {
        asr: kindStatus(message.asr),
        llm: kindStatus(message.llm),
        embed: kindStatus(message.embed),
        memory: Number.isFinite(message.memory) && message.memory > 0 ? message.memory : null,
        fit: fitsOf(message.fit)
      }
      settle('status', lastStatus)
      attempt(keepPick)
      // a model on its way keeps the config it was given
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
    case 'checkin-drafted':
    case 'week-summarized':
    case 'answer':
    case 'caught-up':
    case 'catchup-primed':
    case 'message-translated':
    case 'live-summary':
    case 'chapters':
    case 'my-minutes':
    case 'similar':
    case 'fitted':
      settle(message.id, message)
      break
    // { NAME: { size, cached } }
    case 'nmt-status':
      settle('nmt-status', message)
      break
    case 'answer-delta':
      attempt(() => waiting.get(message.id)?.onDelta?.(message.text))
      break
    // an older worker says only the share, not the count
    case 'minutes-progress':
    case 'detect-progress':
    case 'ambient-progress':
      attempt(() => waiting.get(message.id)?.onProgress?.(message.percentage, countsOf(message)))
      break
    case 'error':
      if (message.id !== undefined) fail(message.id, message.message, message.cancelled, message)
      // a Bergamot model that couldn't be removed: only the removal waiting on it hears it
      else if (message.kind === 'nmt' && deletingNmt !== null && message.model === deletingNmt) {
        fail('nmt-status', message.message)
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
  lastHeard = Date.now()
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
  const now = Date.now()
  if (now - lastHeard < WATCH.QUIET_MS) return
  if (!probedAt) {
    probedAt = now
    send({ t: 'status' }) // its answer (or any word) counts as heard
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
  // 'no-model' with the Bergamot models it needs: for the window's own words
  if (typeof frame?.code === 'string') error.code = frame.code
  if (Array.isArray(frame?.models)) {
    error.models = frame.models.filter((model) => typeof model === 'string').slice(0, 4)
  }
  entry.reject(error)
}

// Requests sent and not answered, by model: a call's diagnostics say it each second (calllog.js)
const BUSY_OF = {
  transcribe: 'asr',
  translate: 'nmt',
  minutes: 'llm',
  detect: 'llm',
  catchup: 'llm',
  'catchup-prime': 'llm',
  'translate-message': 'nmt',
  live: 'llm',
  chapters: 'llm',
  ask: 'llm',
  prepare: 'llm',
  'checkin-draft': 'llm',
  'week-summary': 'llm',
  board: 'llm'
}

const busyIds = new Map() // request id -> 'asr' | 'llm' | 'nmt'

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

// the jobs that only follow the call wait while it struggles; what you ask for does not
const strain = createStrain()

export function noteCall(reading) {
  strain.note(reading, Date.now())
}

export function strained() {
  return strain.strained(Date.now())
}

export function resetStrain() {
  strain.reset()
}

function ask(id, message, onProgress, onDelta) {
  return new Promise((resolve, reject) => {
    // A job asked after a quiet while starts its own count, not one that ran out already
    if (!jobsWaiting()) lastHeard = Date.now()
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

// { asr: { model, loaded, cached, size, downloaded }, llm, memory, fit }
export function status() {
  if (waiting.has('status')) return waiting.get('status').promise
  const promise = ask('status', { t: 'status' })
  waiting.get('status').promise = promise
  return promise
}

export function lastKnownStatus() {
  return lastStatus
}

// The first model on this computer becomes the picked one; a stored pick is never written over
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

// the download is the Settings' business: nothing loads while no model is here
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

// the worker loads the model its config names, so the config goes there first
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

// pcm: Int16Array of 16 kHz mono, at most 30 s → { text, segments, ms, language, detected }
export async function transcribe(pcm, { language = settings.get('speechLanguage') } = {}) {
  const id = 'asr:' + ++nextId
  if (!(await ready('asr'))) throw noModelError()
  return ask(id, { t: 'transcribe', id, pcm: int16ToBase64(pcm), language })
}

// transcript: [{ name, startMs, text }] → { minutes, model, at }; `space` and `callId` keep them as yours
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

// Needs no model
export async function myMinutes(space, callId) {
  const id = 'mine:' + ++nextId
  const { kept } = await ask(id, { t: 'my-minutes', id, space, callId })
  return kept || null
}

// → { text, from, to, via }, via null when it came back as it was
export function translate(text, { from = '', to }) {
  const id = 'nmt:' + ++nextId
  return ask(id, { t: 'translate', id, text, from, to })
}

// With no model here, nothing is asked and nothing downloads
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

// space: '<identity key>/<room id>', so each identity keeps its own → { added, removed, total }
export function index(space, docs) {
  const id = 'index:' + ++nextId
  return ask(id, { t: 'index', id, space, docs })
}

export function hasEmbedModel() {
  return lastKnownStatus()?.embed?.cached === true
}

// → [{ a, b }], closest first; never downloads the model, and only a person merges them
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

// → { promise, cancel }; onDelta(text) as the answer grows
export function askMeetings(space, question, { onDelta, exclude, today } = {}) {
  const id = 'ask:' + ++nextId
  const message = { t: 'ask', id, space, question }
  if (exclude?.length) message.exclude = exclude
  if (today) message.today = today
  const promise = ask(id, message, null, onDelta)
  return { promise, cancel: () => send({ t: 'cancel', id }) }
}

// kind: 'findings', 'follow' or 'questions' → { promise, cancel }; nothing is downloaded by it
export function detect(kind, payload, { onProgress } = {}) {
  const id = 'detect:' + ++nextId
  const promise = (async () => {
    if (!(await ready('llm'))) throw noModelError()
    return ask(id, { t: 'detect', id, kind, ...payload }, onProgress)
  })()
  return { promise, cancel: () => send({ t: 'cancel', id }) }
}

// what they read never leaves this device, and none downloads the model by itself
async function llmJob(prefix, message) {
  const id = prefix + ':' + ++nextId
  if (!(await ready('llm'))) throw noModelError()
  return ask(id, { ...message, id, language: settings.get('speechLanguage') })
}

export function prepareSummary(facts) {
  return llmJob('prepare', { t: 'prepare', facts })
}

// the room worker hands over only your own words
export function draftCheckin(lines) {
  return llmJob('draft', { t: 'checkin-draft', lines })
}

export function summarizeWeek(days) {
  return llmJob('week', { t: 'week-summary', days })
}

// One at a time, behind the minutes and Ask; a newer job of a kind replaces the one before it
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

// `callId` lets it start from what readAhead read of that call
export function catchUp(transcript, people, options = {}) {
  const message = { t: 'catchup', transcript, people }
  if (typeof options.callId === 'string') message.callId = options.callId
  return followJob('catchup', message, options)
}

// Never in a secure room (`secure` must be false), never downloads the model
export function readAhead(callId, transcript, people, { secure } = {}) {
  return followJob('prime', {
    t: 'catchup-prime',
    callId,
    transcript,
    people,
    secure: secure === false ? false : true
  })
}

export function dropReadAhead(callId) {
  if (!started) return
  send({ t: 'catchup-drop', ...(typeof callId === 'string' && { callId }) })
}

// never in a secure room; '@name' mention ranges go through as typed and never reach the model
export function translateMessage(text, { to, from = '', secure, mentions = [] } = {}) {
  const id = 'tmsg:' + ++nextId
  const message = { t: 'translate-message', id, text, to, secure: secure === false ? false : true }
  if (from) message.from = from
  const ranges = (Array.isArray(mentions) ? mentions : [])
    .filter((mention) => Number.isInteger(mention?.start) && Number.isInteger(mention?.end))
    .map(({ start, end }) => ({ start, end }))
  if (ranges.length > 0) message.mentions = ranges
  return { promise: ask(id, message), cancel: () => send({ t: 'cancel', id }) }
}

// a name that isn't one is left out
export function nmtStatus(models) {
  return ask('nmt-status', { t: 'nmt-status', models })
}

// one at a time; cancelNmt stops it
export function downloadNmt(model) {
  return ask('load:nmt', { t: 'nmt-load', model })
}

export function cancelNmt() {
  send({ t: 'cancel-load', kind: 'nmt' })
}

// the worker answers with that model's nmt-status, the waiter nmtStatus keys: ask one at a time
let deletingNmt = null

export function deleteNmt(model) {
  deletingNmt = model
  return ask('nmt-status', { t: 'nmt-delete', model }).finally(() => {
    if (deletingNmt === model) deletingNmt = null
  })
}

export function liveSummary(transcript, people, options) {
  return followJob('live', { t: 'live', transcript, people }, options)
}

// mode 'cached' reads what was kept and needs no model; 'redo' writes them again
export function chapters(space, callId, transcript, { mode = '', onProgress } = {}) {
  const message = { t: 'chapters', space, callId, transcript, mode }
  return followJob('chapters', message, { cached: mode === 'cached', onProgress })
}

export function onProgress(fn) {
  progressListeners.add(fn)
  return () => progressListeners.delete(fn)
}

export function onStatus(fn) {
  statusListeners.add(fn)
  return () => statusListeners.delete(fn)
}
