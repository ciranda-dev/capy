import { openMicStream } from './devices.js'
import { report } from '../safe.js'

const FLOOR_DB = -60
const FALL = 0.12

export function levelOf(samples) {
  let sum = 0
  for (const sample of samples) sum += sample * sample
  const db = 20 * Math.log10(Math.sqrt(sum / samples.length) || 1e-8)
  return Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB))
}

export async function startMic(onLevel, { onEnded } = {}) {
  const stream = await openMicStream()
  const [track] = stream.getAudioTracks()

  const context = new window.AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 1024
  // never connected to context.destination, so you don't hear yourself
  context.createMediaStreamSource(stream).connect(analyser)

  const samples = new Float32Array(analyser.fftSize)
  let listener = onLevel
  let ended = onEnded
  let muted = false
  let level = 0
  let pending = null
  let stopped = false

  function read() {
    pending = null
    if (stopped) return
    try {
      analyser.getFloatTimeDomainData(samples)
      const target = levelOf(samples)
      level = target > level ? target : level + (target - level) * FALL
      listener(level)
    } catch (err) {
      report(err)
    }
    next()
  }

  function next() {
    if (stopped) return
    pending = document.hidden
      ? { timer: setTimeout(read, 250) }
      : { raf: requestAnimationFrame(read) }
  }
  read()

  track.addEventListener('ended', () => {
    if (stopped) return
    stop()
    if (ended) ended()
  })

  function stop() {
    if (stopped) return
    stopped = true
    if (pending?.raf) cancelAnimationFrame(pending.raf)
    if (pending?.timer) clearTimeout(pending.timer)
    for (const t of stream.getTracks()) t.stop()
    context.close().catch(() => {})
    try {
      listener(0)
    } catch (err) {
      report(err)
    }
  }

  return {
    stream,
    setMuted(value) {
      muted = value
    },
    get muted() {
      return muted
    },
    setOnLevel(fn) {
      listener = fn
    },
    onEnded(fn) {
      ended = fn
    },
    stop
  }
}
