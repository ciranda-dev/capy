// fail closed: with an effect picked, the raw camera never goes out, even when the effect breaks
import * as settings from '../settings.js'
import * as bus from '../bus.js'
import { t, liveWords } from '../i18n.js'
import { report } from '../safe.js'
import { setSourceOf } from './devices.js'
import { createBackdrop, unsupportedReason } from '../../vendor/backdrop/index.js'

export const KEY = 'background'
const DEFAULT = { mode: 'off', strength: 'light', image: 'mist' }
export const OWN_MAX = 3
const SLOW_SHOWS = 4000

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

export function modeOf(background = current()) {
  if (background.mode === 'blur') return background.strength
  return background.mode
}

function kindOf(mode) {
  return mode === 'image' ? 'image' : 'blur'
}

export function save(next) {
  settings.set(KEY, { ...current(), ...next })
}

export function onChange(fn) {
  return settings.onChange(KEY, () => fn(current()))
}

export function modeWords(background = current()) {
  if (background.mode === 'blur') {
    return background.strength === 'strong' ? t('Strong blur') : t('Light blur')
  }
  if (background.mode === 'image') return t('Picture')
  return t('Off')
}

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

const verdicts = new Map()
export function verdictOf(kind) {
  return verdicts.get(kind) || null
}
export function forgetVerdict(kind) {
  verdicts.delete(kind)
}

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

export function statusOf(stream) {
  const entry = stream && effects.get(stream)
  if (!entry) return null
  return { status: entry.status, ms: entry.ms ?? null, reason: entry.reason ?? null }
}

export function effectOf(stream) {
  return (stream && effects.get(stream)?.effect) || null
}

export function statsOf(stream) {
  return effectOf(stream)?.stats() || null
}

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
  if (track.readyState === 'ended') return stream
  let image = null
  if (mode === 'image') image = await pictureBitmap(background.image).catch(() => null)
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
    () => {}
  )
}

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

let requestId = 0
const ASK_WAIT = 8000 // an older worker that doesn't know the ask never answers it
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

export async function listOwn() {
  const message = await ask('backgrounds', {}, 'backgrounds')
  return (message.list || []).map((item) => ({
    id: item.id,
    thumb: 'data:image/webp;base64,' + item.thumb
  }))
}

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
