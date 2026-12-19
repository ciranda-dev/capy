// The microphone, opened and measured here in the renderer: getUserMedia captures the one
// picked in Audio & video (devices.js) with Chromium's echo cancellation, noise suppression
// and gain control, and Web Audio reads how loud it is (muted too, locally: 10.3 says when
// you speak while muted). Nothing is played back here; voice.js sends the same stream to the
// room.
import { openMicStream } from './devices.js'
import { report } from '../safe.js'

const FLOOR_DB = -60 // quieter than this reads as silence
const FALL = 0.12 // the level rises at once and falls back by this share of the gap per frame

// How loud some samples are, from 0 (silence) to 1: RMS, the energy of the piece, steadier
// than its peak, in dB from FLOOR_DB to 0. Also used for the voices that come in (voice.js)
export function levelOf(samples) {
  let sum = 0
  for (const sample of samples) sum += sample * sample
  const db = 20 * Math.log10(Math.sqrt(sum / samples.length) || 1e-8)
  return Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB))
}

// startMic(onLevel, { onEnded }) → { stream, setMuted(muted), muted, setOnLevel(fn),
// onEnded(fn), stop() }. onLevel gets a number from 0 (silence) to 1 (as loud as it gets) on
// every frame; the lobby hands the open mic to the call, which listens from then on
// (setOnLevel). Rejects like getUserMedia: NotAllowedError (permission denied), NotFoundError
// (no mic). onEnded runs when the device goes away (unplugged, taken by the system)
export async function startMic(onLevel, { onEnded } = {}) {
  const stream = await openMicStream()
  const [track] = stream.getAudioTracks()

  const context = new window.AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 1024
  // Measured only: never connected to context.destination, so you don't hear yourself
  context.createMediaStreamSource(stream).connect(analyser)

  const samples = new Float32Array(analyser.fftSize)
  let listener = onLevel
  let ended = onEnded
  let muted = false
  let level = 0
  let pending = null // the next read: an animation frame, or a timer while the window is hidden
  let stopped = false

  function read() {
    pending = null
    if (stopped) return
    // The next frame is asked for whatever happens in this one: a listener that throws once
    // must not stop the meter (and the "You're muted" warning that rides on it) for good. A
    // throw is reported once, not at every frame
    try {
      analyser.getFloatTimeDomainData(samples)
      // Muted, the level still moves: the voice detector hears you to say you're muted, and the
      // meter shows you that you are. Nothing leaves this computer, since voice.js is paused
      const target = levelOf(samples)
      // Up at once, down slowly, so the meter follows the voice without flickering
      level = target > level ? target : level + (target - level) * FALL
      listener(level)
    } catch (err) {
      report(err)
    }
    next()
  }

  // Every frame while the window shows; a few times a second while it's hidden or covered,
  // when Chromium stops animation frames, so a meter (the lobby's) still moves
  function next() {
    if (stopped) return // stopped from inside the frame (the listener hung up)
    pending = document.hidden
      ? { timer: setTimeout(read, 250) }
      : { raf: requestAnimationFrame(read) }
  }
  read()

  // The device went away (unplugged, taken by the system)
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
    for (const t of stream.getTracks()) t.stop() // what turns macOS's orange mic dot off
    context.close().catch(() => {})
    try {
      listener(0)
    } catch (err) {
      report(err)
    }
  }

  return {
    stream, // what voice.js encodes and sends to the room
    // Muted keeps the device open and the meter moving, for the "You're muted" warning; the
    // sender pauses, so nothing goes out. stop() lets it go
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
