// The effect's dedicated worker: reads the camera's frames (a ReadableStream of VideoFrames from
// MediaStreamTrackProcessor), draws each with the mask on an OffscreenCanvas in WebGL2, and writes
// the result to the generator track's WritableStream. Started by index.js; messages:
//
//   in:  start { readable, writable, model, mode, image, gpuTiming }, set { mode, image },
//        check { id, durationMs }, stop
//   out: state { state, reason, message }, stats { … }, checked { id, ok, p50, p95, frames }
//
// A failure's reason, as @ciranda/backdrop-react-native names it: 'broken' (the engine, the GPU
// context or the picture failed), 'slow' (under 12 frames a second for 5 s), or 'unsupported'
//
// Fail closed: with an effect picked, a frame goes out only as the composite. Before the first
// one is ready nothing goes out; when the engine breaks or can't keep up, the generator's stream
// is aborted, which ends its track and every clone of it, and nothing more is written.
import { parseModel } from './tflite.js'
import { planModel } from './graph.js'
import { createContext } from './gpu/gl.js'
import { Engine } from './gpu/engine.js'
import { Compositor } from './gpu/compositor.js'
import { createGovernor, createCheck } from './governor.js'

const STATS_EVERY = 1000
const EFFECTS = new Set(['light', 'strong', 'image'])

let mode = 'off'
let reader = null
let writer = null
let canvas = null
let gl = null
let engine = null
let compositor = null
let ready = false
let state = 'loading'
let stopping = false
let lastStats = 0
let timer = null // GPU timing (EXT_disjoint_timer_query_webgl2), the harness only
let checks = []
const pixel = new Uint8Array(4)
const governor = createGovernor()
const gpuTimes = []

function post(message, transfer) {
  globalThis.postMessage(message, transfer || [])
}

function setState(next, reason = null, error = null) {
  if (state === next || state === 'failed' || state === 'ended') return
  state = next
  post({ type: 'state', state, reason, message: error ? String(error.message || error) : null })
}

// Fail closed: the output track ends (and every clone of it), nothing more goes out
function fail(reason, error) {
  if (state === 'failed' || state === 'ended') return
  setState('failed', reason, error)
  ready = false
  writer?.abort(new Error('backdrop: ' + reason)).catch(() => {})
  reader?.cancel().catch(() => {})
}

async function init({ model, image, gpuTiming }) {
  try {
    const plan = planModel(parseModel(new Uint8Array(model)))
    canvas = new globalThis.OffscreenCanvas(640, 360)
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault()
      fail('broken', new Error('The GPU context was lost'))
    })
    gl = createContext(canvas)
    engine = new Engine(gl, plan)
    compositor = new Compositor(gl, engine)
    if (image) compositor.setImage(image)
    image?.close?.()
    // the shaders link in the GPU process meanwhile (KHR_parallel_shader_compile)
    while (!engine.ready() || !compositor.ready()) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    engine.check()
    compositor.check()
    if (gpuTiming) {
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
      if (ext) timer = { ext, pending: [] }
    }
    ready = true
  } catch (err) {
    fail(err.code === 'no-webgl2' || err.code === 'no-float-render' ? 'unsupported' : 'broken', err)
  }
}

function render(frame) {
  const width = frame.displayWidth
  const height = frame.displayHeight
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
    compositor.reset()
  }
  let query = null
  if (timer) {
    query = gl.createQuery()
    gl.beginQuery(timer.ext.TIME_ELAPSED_EXT, query)
  }
  // Waits for the GPU to finish this frame (the compositor's read of the mask does, or one pixel
  // here): the time measured is the frame's real cost, and the canvas holds the whole composite
  // before it becomes a VideoFrame
  const waited = compositor.draw(frame, mode, governor.level)
  if (query) {
    gl.endQuery(timer.ext.TIME_ELAPSED_EXT)
    timer.pending.push(query)
  }
  if (!waited) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
  if (gl.isContextLost()) throw new Error('The GPU context was lost')
  return new globalThis.VideoFrame(canvas, {
    timestamp: frame.timestamp,
    duration: frame.duration ?? undefined,
    alpha: 'discard'
  })
}

function pollTimer() {
  if (!timer) return
  const disjoint = gl.getParameter(timer.ext.GPU_DISJOINT_EXT)
  while (timer.pending.length) {
    const query = timer.pending[0]
    if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break
    if (!disjoint) gpuTimes.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6)
    gl.deleteQuery(query)
    timer.pending.shift()
  }
  while (gpuTimes.length > 120) gpuTimes.shift()
}

function sendStats(now) {
  if (now - lastStats < STATS_EVERY) return
  lastStats = now
  const stats = { type: 'stats', mode, state, ...governor.stats(now) }
  if (timer && gpuTimes.length) {
    const sorted = gpuTimes.slice().sort((a, b) => a - b)
    stats.gpuP50 = Math.round(sorted[Math.floor(sorted.length * 0.5)] * 100) / 100
    stats.gpuP95 =
      Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] * 100) /
      100
  }
  post(stats)
}

async function pump() {
  for (;;) {
    let result
    try {
      result = await reader.read()
    } catch {
      break
    }
    if (result.done) break
    const frame = result.value
    if (stopping || state === 'failed') {
      frame.close()
      continue
    }
    if (mode === 'off') {
      // no effect picked: the camera goes as it is, which is what the person asked for
      try {
        await writer.write(frame)
        setState('running')
      } catch {
        frame.close()
        break
      }
      continue
    }
    if (!ready) {
      frame.close() // nothing goes out before the first composite
      governor.drop()
      continue
    }
    const started = performance.now()
    let out
    try {
      out = render(frame)
    } catch (err) {
      frame.close()
      fail('broken', err)
      continue
    }
    frame.close()
    const now = performance.now()
    const ms = now - started
    try {
      await writer.write(out)
    } catch {
      out.close()
      break
    }
    governor.record(ms, now)
    for (const check of checks) check.add(ms, now)
    checks = checks.filter((check) => {
      if (!check.done(now)) return true
      post({ type: 'checked', id: check.id, ...check.verdict() })
      return false
    })
    setState('running')
    pollTimer()
    sendStats(now)
    if (governor.failed) fail(governor.failed)
  }
  if (state !== 'failed') {
    writer?.close().catch(() => {})
    setState('ended')
  }
}

globalThis.onmessage = ({ data }) => {
  switch (data.type) {
    case 'start':
      reader = data.readable.getReader()
      writer = data.writable.getWriter()
      mode = data.mode
      init(data)
      pump()
      break
    case 'set': {
      const was = mode
      if (data.mode) mode = data.mode
      if (data.image !== undefined && compositor) compositor.setImage(data.image)
      data.image?.close?.()
      if (EFFECTS.has(mode) && !EFFECTS.has(was)) {
        compositor?.reset()
        governor.reset()
      }
      break
    }
    case 'check': {
      // with no effect there is nothing to measure: it keeps up
      if (!EFFECTS.has(mode)) {
        post({ type: 'checked', id: data.id, ok: true, p50: null, p95: null, frames: 0 })
        break
      }
      const check = createCheck({ durationMs: data.durationMs, limitMs: data.limitMs })
      check.id = data.id
      checks.push(check)
      break
    }
    case 'stop':
      stopping = true
      reader?.cancel().catch(() => {})
      writer?.close().catch(() => {})
      setState('ended')
      try {
        compositor?.destroy()
        engine?.destroy()
      } catch {}
      globalThis.close()
      break
  }
}
