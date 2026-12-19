// Background effects in calls: blur, or a picture behind you, drawn on this computer before your
// picture goes out, by @ciranda/backdrop (renderer/vendor/backdrop, Ciranda's Apache-2.0
// module: a person mask from MediaPipe's Selfie Segmentation model run in WebGL2 in a worker of
// this window, no WebAssembly, nothing fetched, nothing sent). What is picked is this device's
// (settings.js `background`), never the account's.
//
// openCamera() (camera.js) passes the camera through withBackground(): with Off the stream comes
// back untouched; with an effect, a new stream whose only video track is the effect's own, which
// the self view and startVideo read, so what you see is what goes out. Fail closed: with an effect
// picked nothing of the camera goes out until the first frame is drawn with it, and when the
// effect breaks or can't keep up its track ends (and every clone of it, startVideo's too), never
// falling back to the camera as it is.
import * as settings from '../settings.js'
import * as bus from '../bus.js'
import { t, liveWords } from '../i18n.js'
import { report } from '../safe.js'
import { setSourceOf } from './devices.js'
import { createBackdrop, unsupportedReason } from '../../vendor/backdrop/index.js'

export const KEY = 'background'
const DEFAULT = { mode: 'off', strength: 'light', image: 'mist' }
export const OWN_MAX = 3 // pictures of your own kept on this device
const SLOW_SHOWS = 4000 // ms the "too slow" chip stays

// The four bundled pictures (vendor/backdrop/backgrounds), named for the screen reader only
export const PICTURES = ['mist', 'linen', 'lamp', 'dusk']
const PICTURE_NAMES = liveWords(() => ({
  mist: t('Mist'),
  linen: t('Linen'),
  lamp: t('Lamp light'),
  dusk: t('Dusk')
}))

export function pictureName(id) {
  return PICTURE_NAMES[id] || ''
}

export function pictureUrl(id) {
  return new URL('../../vendor/backdrop/backgrounds/' + id + '.webp', import.meta.url).href
}

// The setting, whatever an older or a broken value says
export function current() {
  const value = settings.get(KEY)
  const out = { ...DEFAULT, ...(value && typeof value === 'object' ? value : {}) }
  if (!['off', 'blur', 'image'].includes(out.mode)) out.mode = 'off'
  if (!['light', 'strong'].includes(out.strength)) out.strength = 'light'
  if (
    typeof out.image !== 'string' ||
    !(PICTURES.includes(out.image) || /^own:[\w-]{1,64}$/.test(out.image))
  ) {
    out.image = 'mist'
  }
  return out
}

// The module's mode for a setting: 'off' | 'light' | 'strong' | 'image'
export function modeOf(background = current()) {
  if (background.mode === 'blur') return background.strength
  return background.mode
}

// 'blur' or 'image': the 2-second check's verdict stands per kind
function kindOf(mode) {
  return mode === 'image' ? 'image' : 'blur'
}

export function save(next) {
  settings.set(KEY, { ...current(), ...next })
}

export function onChange(fn) {
  return settings.onChange(KEY, () => fn(current()))
}

// The words of a mode, for the lobby button's label and the caret menu
export function modeWords(background = current()) {
  if (background.mode === 'blur') {
    return background.strength === 'strong' ? t('Strong blur') : t('Light blur')
  }
  if (background.mode === 'image') return t('Picture')
  return t('Off')
}

// Why the effect can't run in this window, or null: the module's reason (no WebGL2, no float
// render targets, no insertable streams)
export function unavailable() {
  try {
    return unsupportedReason()
  } catch {
    return 'no-webgl2'
  }
}

let engine = null
function backdrop() {
  if (!engine) {
    engine = createBackdrop().catch((err) => {
      engine = null
      throw err
    })
  }
  return engine
}

// The check's verdicts since Capy started: kind → { ok, p95 }. A refused effect picked again
// measures again
const verdicts = new Map()
export function verdictOf(kind) {
  return verdicts.get(kind) || null
}
export function forgetVerdict(kind) {
  verdicts.delete(kind)
}

// The effect of each processed stream: stream → entry
const effects = new Map()
const statusListeners = new Set()

export function onStatus(fn) {
  statusListeners.add(fn)
  return () => statusListeners.delete(fn)
}

function notify(stream) {
  const status = statusOf(stream)
  for (const fn of statusListeners) {
    try {
      fn(stream, status)
    } catch (err) {
      report(err)
    }
  }
}

// What the chip on your preview or tile says: { status, ms, reason }. status: 'loading' (getting
// the effect ready), 'checking' (the 2 s check), 'on', 'lower' (drawn rougher: levels 2-3),
// 'slow' (the check failed; ms its p95), 'failed' (fail closed), or null for a stream with none
export function statusOf(stream) {
  const entry = stream && effects.get(stream)
  if (!entry) return null
  return { status: entry.status, ms: entry.ms ?? null, reason: entry.reason ?? null }
}

export function effectOf(stream) {
  return (stream && effects.get(stream)?.effect) || null
}

// The stats of the effect on a stream (measured: p50, p95, level, dropped), for the call log
export function statsOf(stream) {
  return effectOf(stream)?.stats() || null
}

// Whether Windows already blurs this camera (Chromium's read-only `backgroundBlur`, which
// Windows Studio Effects sets): Capy then adds nothing, and nothing in the OS is turned on or off
export function systemBlur(stream) {
  if (!/^Win/.test(globalThis.navigator?.platform || '')) return false
  const track = effects.get(stream)?.effect.source || stream?.getVideoTracks()[0]
  try {
    return track?.getSettings?.().backgroundBlur === true
  } catch {
    return false
  }
}

export class BackgroundUnavailable extends Error {
  constructor(cause) {
    super('The background effect is not available on this computer')
    this.name = 'BackgroundUnavailable'
    this.cause = cause
  }
}

// The camera's stream with the effect picked on this device. Off: the same stream, untouched.
// Throws BackgroundUnavailable when an effect is picked but can't run here: the camera then
// doesn't open, rather than go out as it is (the caller lets the raw stream go)
export async function withBackground(stream, background = current()) {
  const mode = modeOf(background)
  const [track] = stream.getVideoTracks()
  if (mode === 'off' || !track || systemBlur(stream)) return stream
  let engine
  try {
    engine = await backdrop()
  } catch (err) {
    throw new BackgroundUnavailable(err)
  }
  if (track.readyState === 'ended') return stream // unplugged meanwhile: the caller says so
  let image = null
  if (mode === 'image') image = await pictureBitmap(background.image).catch(() => null)
  // a picture that can't be read is drawn as a strong blur by the module meanwhile: never the room
  const effect = engine.attach(track, { mode, image, stopSource: true })
  image?.close?.()
  const out = new window.MediaStream([effect.track])
  for (const audio of stream.getAudioTracks()) out.addTrack(audio)
  setSourceOf(out, track)
  const entry = {
    effect,
    kind: kindOf(mode),
    status: 'loading',
    ms: null,
    reason: null,
    slowTimer: null
  }
  effects.set(out, entry)
  effect.on('state', ({ state, reason }) => {
    if (state === 'running') {
      if (entry.status === 'loading') startCheck(out, entry)
    } else if (state === 'failed') {
      entry.status = 'failed'
      entry.reason = reason
    } else if (state === 'ended') {
      effects.delete(out)
      clearTimeout(entry.slowTimer)
      return
    }
    notify(out)
  })
  effect.on('stats', (stats) => {
    if (entry.status !== 'on' && entry.status !== 'lower') return
    const next = stats.level >= 2 ? 'lower' : 'on'
    if (next === entry.status) return
    entry.status = next
    notify(out)
  })
  return out
}

// The first 2 s of an effect on a real camera say whether this computer keeps up
function startCheck(stream, entry) {
  const verdict = verdicts.get(entry.kind)
  if (verdict?.ok) {
    entry.status = 'on'
    return
  }
  entry.status = 'checking'
  entry.effect.check({ durationMs: 2000 }).then(
    (result) => {
      verdicts.set(entry.kind, { ok: result.ok, p95: result.p95 })
      if (!effects.has(stream)) return
      if (result.ok) {
        entry.status = 'on'
      } else {
        entry.status = 'slow'
        entry.ms = result.p95 === null ? null : Math.round(result.p95)
      }
      notify(stream)
    },
    () => {} // the effect ended or failed meanwhile: its state says so
  )
}

// A new pick, applied to a stream that has an effect: true when it took it live; false when the
// stream must open again (it has none and an effect is now picked, or the other way round)
export async function retune(stream, background = current()) {
  const entry = effects.get(stream)
  const mode = modeOf(background)
  if (!entry) return mode === 'off'
  if (mode === 'off') {
    await entry.effect.set({ mode: 'off' })
    entry.status = 'on'
    notify(stream)
    return true
  }
  const image =
    mode === 'image' ? await pictureBitmap(background.image).catch(() => null) : undefined
  await entry.effect.set(image === undefined ? { mode } : { mode, image })
  image?.close?.()
  const kind = kindOf(mode)
  if (kind !== entry.kind || !verdicts.get(kind)?.ok) {
    entry.kind = kind
    entry.ms = null
    startCheck(stream, entry)
  }
  notify(stream)
  return true
}

// The slow chip shows for a while, then the row's sub line carries it
export function slowShown(stream, fn) {
  const entry = effects.get(stream)
  if (!entry) return
  clearTimeout(entry.slowTimer)
  entry.slowTimer = setTimeout(fn, SLOW_SHOWS)
}

async function pictureBitmap(id) {
  if (id.startsWith('own:')) return await ownBitmap(id.slice(4))
  const response = await fetch(pictureUrl(id))
  if (!response.ok) throw new Error('picture ' + id + ': ' + response.status)
  return await window.createImageBitmap(await response.blob())
}

// Your own pictures: the worker keeps them, per identity, under
// app-storage/backgrounds/<identity>/ (re-encoded, every metadata chunk gone); the window gets a
// small thumbnail of each over the pipe, and the picture itself when the effect needs it, never a
// path to read
let requestId = 0
const ASK_WAIT = 8000 // ms: a worker that doesn't know the ask (an older one) never answers it
function ask(type, payload, reply) {
  const ref = 'bg' + ++requestId
  const answer = bus.once(reply, (message) => message.ref === ref)
  bus.send(type, { ...payload, ref })
  let timer = null
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(type + ': no answer')), ASK_WAIT)
  })
  return Promise.race([answer, late]).finally(() => clearTimeout(timer))
}

function bytesOf(base64) {
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

// → [{ id, thumb: 'data:image/webp;base64,…' }], oldest first
export async function listOwn() {
  const message = await ask('backgrounds', {}, 'backgrounds')
  return (message.list || []).map((item) => ({
    id: item.id,
    thumb: 'data:image/webp;base64,' + item.thumb
  }))
}

// The system's open dialog through main; the worker reads and re-encodes the file it picked.
// → { id } or { error: 'unreadable' | 'full' } or null (nothing picked)
export async function addOwn() {
  const path = await window.bridge.openImage?.()
  if (!path) return null
  const message = await ask('background-add', { path }, 'background-added')
  return message.error ? { error: message.error } : { id: message.id }
}

export async function removeOwn(id) {
  await ask('background-remove', { id }, 'background-removed')
  if (current().image === 'own:' + id) {
    save({ mode: current().mode === 'image' ? 'off' : current().mode, image: 'mist' })
  }
}

async function ownBitmap(id) {
  const message = await ask('background-get', { id }, 'background')
  if (!message.data) throw new Error('no such picture')
  return await window.createImageBitmap(new Blob([bytesOf(message.data)], { type: 'image/webp' }))
}
