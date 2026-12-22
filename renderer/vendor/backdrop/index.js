// @ciranda/backdrop: background blur and replacement for a camera track, on this device.
//
//   const backdrop = await createBackdrop()
//   const effect = backdrop.attach(cameraTrack, { mode: 'light' })
//   video.srcObject = new MediaStream([effect.track])
//   effect.set({ mode: 'image', image: bitmap })
//
// The camera's frames go to a dedicated worker (lib/worker.js) as a stream, are drawn there with a
// person mask in WebGL2, and come back as the frames of a new track. Nothing is fetched but the
// model this package ships (or the bytes the host passes), nothing is sent anywhere, and with an
// effect picked no frame goes out unprocessed (fail closed). See README.md.
import { parseModel } from './lib/tflite.js'
import { planModel } from './lib/graph.js'
import { requirements } from './lib/gpu/gl.js'

export { CHECK_MS, FAIL_FPS, FAIL_AFTER_MS, STEP_DOWN_MS } from './lib/governor.js'

export const MODES = Object.freeze(['off', 'light', 'strong', 'image'])

// The model this package ships: MediaPipe Selfie Segmentation (landscape, 256 × 144), Apache-2.0
export const MODEL_URL = new URL('./models/selfie_segmentation_landscape.tflite', import.meta.url)
export const MODEL_SHA256 = 'a77d03f4659b9f6b6c1f5106947bf40e99d7655094b6527f214ea7d451106edd'
const WORKER_URL = new URL('./lib/worker.js', import.meta.url)

export class BackdropError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'BackdropError'
    this.code = code
  }
}

let supportCache

// Why the effect can't run in this window, or null when it can: 'no-insertable-streams' (no
// MediaStreamTrackProcessor or MediaStreamTrackGenerator), 'no-worker', 'no-offscreen-canvas',
// 'no-webgl2', 'no-float-render' (WebGL2 without EXT_color_buffer_float)
export function unsupportedReason() {
  if (supportCache !== undefined) return supportCache
  supportCache = probe()
  return supportCache
}

export function isSupported() {
  return unsupportedReason() === null
}

function probe() {
  const g = globalThis
  if (typeof g.MediaStreamTrackProcessor !== 'function') return 'no-insertable-streams'
  if (typeof g.MediaStreamTrackGenerator !== 'function') return 'no-insertable-streams'
  if (typeof g.Worker !== 'function') return 'no-worker'
  if (typeof g.OffscreenCanvas !== 'function' || typeof g.VideoFrame !== 'function') {
    return 'no-offscreen-canvas'
  }
  try {
    const gl = new g.OffscreenCanvas(1, 1).getContext('webgl2')
    const missing = requirements(gl)
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return missing
  } catch {
    return 'no-webgl2'
  }
}

async function sha256(bytes) {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return null
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

// createBackdrop({ model, sha256, workerUrl }) → Promise<Backdrop>. model: the .tflite bytes
// (Uint8Array or ArrayBuffer) or a same-origin URL; the bundled one when left out, checked
// against MODEL_SHA256 (or the `sha256` given). The model is read and planned here, so a broken
// or unsupported one rejects now rather than at the first frame
export async function createBackdrop({ model = MODEL_URL, sha256: expected, workerUrl } = {}) {
  const reason = unsupportedReason()
  if (reason) {
    throw new BackdropError('Background effects are not supported here: ' + reason, reason)
  }
  let bytes
  if (model instanceof Uint8Array) bytes = model
  else if (model instanceof ArrayBuffer) bytes = new Uint8Array(model)
  else {
    try {
      const response = await fetch(model)
      if (!response.ok) throw new Error('HTTP ' + response.status)
      bytes = new Uint8Array(await response.arrayBuffer())
    } catch (err) {
      throw new BackdropError('The model could not be read: ' + err.message, 'model')
    }
  }
  const want = expected ?? (model === MODEL_URL ? MODEL_SHA256 : null)
  if (want) {
    const got = await sha256(bytes)
    if (got !== null && got !== want) {
      throw new BackdropError('The model is not the expected one', 'model')
    }
  }
  try {
    planModel(parseModel(bytes))
  } catch (err) {
    throw new BackdropError('The model cannot run here: ' + err.message, 'model')
  }
  return new Backdrop(bytes, workerUrl || WORKER_URL)
}

class Backdrop {
  constructor(bytes, workerUrl) {
    this.bytes = bytes
    this.workerUrl = workerUrl
    this.effects = new Set()
  }

  // attach(track, { mode, image, stopSource, gpuTiming }) → Effect. track: a live video
  // MediaStreamTrack (a camera). mode: 'off' | 'light' | 'strong' | 'image' (default 'light');
  // image: an ImageBitmap for 'image' (copied: the caller keeps its own). stopSource: stopping the
  // effect's track also stops `track` (default false)
  attach(track, options = {}) {
    if (!track || track.kind !== 'video') {
      throw new BackdropError('A video track is needed', 'track')
    }
    if (track.readyState === 'ended') throw new BackdropError('The track has ended', 'track')
    const effect = new Effect(this, track, options)
    this.effects.add(effect)
    return effect
  }

  // Stops every effect it started
  destroy() {
    for (const effect of this.effects) effect.stop()
    this.effects.clear()
  }
}

function checkMode(mode) {
  if (!MODES.includes(mode)) throw new BackdropError('Unknown mode: ' + mode, 'mode')
  return mode
}

async function copyImage(image) {
  if (!image) return null
  return await globalThis.createImageBitmap(image)
}

class Effect {
  constructor(
    backdrop,
    source,
    { mode = 'light', image = null, stopSource = false, gpuTiming = false }
  ) {
    this.backdrop = backdrop
    this.source = source
    this.mode = checkMode(mode)
    this.state = 'loading'
    this.reason = null
    this.listeners = { state: new Set(), stats: new Set() }
    this.lastStats = null
    this.checks = new Map()
    this.nextCheck = 1
    this.stopped = false
    this.stopSource = stopSource

    const processor = new globalThis.MediaStreamTrackProcessor({ track: source })
    const generator = new globalThis.MediaStreamTrackGenerator({ kind: 'video' })
    this.track = generator
    this.processor = processor
    this.started = false
    // The effect's own track stops the effect (and the camera, with stopSource) when it is stopped
    const nativeStop = generator.stop.bind(generator)
    this.nativeStop = nativeStop
    generator.stop = () => this.stop()

    let resolveReady
    let rejectReady
    this.ready = new Promise((resolve, reject) => {
      resolveReady = resolve
      rejectReady = reject
    })
    this.ready.catch(() => {}) // an effect nobody awaits doesn't make an unhandled rejection
    this.settle = { resolve: resolveReady, reject: rejectReady }

    this.worker = new globalThis.Worker(backdrop.workerUrl, { type: 'module', name: 'backdrop' })
    this.worker.onmessage = ({ data }) => this.onMessage(data)
    this.worker.onerror = (event) => {
      event.preventDefault?.()
      this.onMessage({
        type: 'state',
        state: 'failed',
        reason: 'broken',
        message: event.message || 'worker error'
      })
    }
    const model = backdrop.bytes.slice().buffer
    copyImage(image).then(
      (bitmap) => {
        if (this.stopped) return bitmap?.close()
        const transfer = [processor.readable, generator.writable, model]
        if (bitmap) transfer.push(bitmap)
        this.started = true
        this.worker.postMessage(
          {
            type: 'start',
            readable: processor.readable,
            writable: generator.writable,
            model,
            mode: this.mode,
            image: bitmap,
            gpuTiming
          },
          transfer
        )
      },
      (err) =>
        this.onMessage({ type: 'state', state: 'failed', reason: 'broken', message: err.message })
    )
  }

  onMessage(data) {
    if (data.type === 'state') {
      if (this.state === 'failed' || this.state === 'ended') return
      this.state = data.state
      this.reason = data.reason || null
      if (data.state === 'running') this.settle.resolve(this)
      if (data.state === 'failed' || data.state === 'ended') {
        const err = new BackdropError(
          data.message || 'The background effect stopped' + (data.reason ? ': ' + data.reason : ''),
          data.reason || data.state
        )
        this.settle.reject(err)
        for (const [, check] of this.checks) check.reject(err)
        this.checks.clear()
        // fail closed here too: the effect ends as with stop(), whatever the worker managed
        this.stop()
      }
      const event = { state: this.state, reason: this.reason, message: data.message || null }
      for (const fn of this.listeners.state) fn(event)
      return
    }
    if (data.type === 'stats') {
      const { type, ...stats } = data
      this.lastStats = stats
      for (const fn of this.listeners.stats) fn(stats)
      return
    }
    if (data.type === 'checked') {
      const check = this.checks.get(data.id)
      if (!check) return
      this.checks.delete(data.id)
      const { type, id, ...verdict } = data
      check.resolve(verdict)
    }
  }

  // set({ mode, image }): a new mode and/or picture, live. Resolves once sent to the worker
  async set({ mode, image } = {}) {
    if (this.stopped) return
    if (mode !== undefined) this.mode = checkMode(mode)
    const message = { type: 'set', mode: this.mode }
    const transfer = []
    if (image !== undefined) {
      message.image = await copyImage(image)
      if (message.image) transfer.push(message.image)
    }
    if (this.stopped) return message.image?.close()
    this.worker.postMessage(message, transfer)
  }

  // check({ durationMs, limitMs }) → Promise<{ ok, p50, p95, frames }>: the time of each frame
  // drawn over the next durationMs (2 s), and whether its p95 is within limitMs (CHECK_MS)
  check({ durationMs = 2000, limitMs } = {}) {
    if (this.stopped) {
      return Promise.reject(
        new BackdropError('The effect is not running', this.reason || this.state)
      )
    }
    const id = this.nextCheck++
    return new Promise((resolve, reject) => {
      this.checks.set(id, { resolve, reject })
      this.worker.postMessage({ type: 'check', id, durationMs, limitMs })
    })
  }

  // The last stats the worker sent (each second while frames are drawn), or null
  stats() {
    return this.lastStats
  }

  // on('state' | 'stats', fn) → a function that stops listening
  on(name, fn) {
    const set = this.listeners[name]
    if (!set) throw new BackdropError('Unknown event: ' + name, 'event')
    set.add(fn)
    return () => set.delete(fn)
  }

  // Stops the effect: its track ends (and the camera too, with stopSource)
  stop() {
    if (this.stopped) return
    this.stopped = true
    this.worker.postMessage({ type: 'stop' })
    setTimeout(() => this.worker.terminate(), 1000)
    this.nativeStop()
    // the camera's frames were never handed to the worker
    if (!this.started) this.processor.readable.cancel?.().catch(() => {})
    if (this.stopSource) this.source.stop()
    this.backdrop.effects.delete(this)
    if (this.state !== 'failed' && this.state !== 'ended') {
      this.onMessage({ type: 'state', state: 'ended', reason: 'stopped' })
    }
  }
}
