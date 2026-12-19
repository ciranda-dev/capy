// Live voice in a call, in the renderer: your microphone is cut into 20 ms pieces and encoded as
// Opus with WebCodecs as the microphone gives them (the browser's echo cancellation, noise
// suppression and gain control, media/devices.js, and no voice filter), and the packets go to the
// room as unordered messages (presence.js). Each person's packets coming back are decoded back in
// order (reorder.js) and played through a small jitter buffer (worklets/playback.js); their level
// lights their tile. Not covered by the Pear docs: WebCodecs and Web Audio come from Chromium.
import { levelOf } from './mic.js'
import { createReorder } from './reorder.js'
import { createVad } from './vad.js'
import { useSpeaker } from './devices.js'
import { toBase64, fromBase64 } from './base64.js'
import { report } from '../safe.js'
import { MAX_AUDIO_QUEUE } from './guard.js'

const RATE = 48000 // Opus's own rate: the AudioContexts run at it, so nothing is resampled twice
const FRAME_US = 20000 // one Opus frame
const FRAME_SAMPLES = 960 // samples in one, at 48 kHz
export const BITRATE = 32000 // bits per second, clear speech in about 70 bytes a frame
const QUIET_AFTER = 300 // ms without a frame from someone: their level falls to 0
const FALL = 0.25 // their level falls by this share of the gap per frame, like yours
const REBUILD_EVERY = 1000 // ms: at most one new decoder a second for one person
const MAX_GAP = 5 // lost frames: a longer run (an outage) isn't filled, it would only add delay

const OPUS = { codec: 'opus', sampleRate: RATE, numberOfChannels: 1 }

// A codec that reports an error is closed for good, and a closed codec throws at every call.
// So after an error a new one takes its place; a codec that fails again and again (the same
// RETRIES errors inside RETRY_WINDOW ms) is given up on rather than rebuilt for ever
const RETRIES = 3
const RETRY_WINDOW = 5000

function workletUrl(name) {
  return new URL('./worklets/' + name, import.meta.url)
}

// Your voice out: startSending(stream, onPacket, { onVoice, onSamples, onBroken }) → {
// setPaused(paused), stop() }. onPacket(bytes, frame) gets each encoded Opus frame and the { seq,
// at } of the 20 ms it holds; onVoice(talking) each change of the voice detector (vad.js), which
// hears exactly what is sent; onSamples(samples) each 20 ms piece of it, 48 kHz, for the
// transcript; onBroken(err) says the encoder keeps failing and nothing is going out any more
export async function startSending(
  stream,
  onPacket,
  { onVoice = () => {}, onSamples = null, onBroken = null } = {}
) {
  const context = new window.AudioContext({ sampleRate: RATE })
  let capture = null
  let encoder = null
  const sent = [] // { seq, at } of the frames the encoder is working on, in its order
  let stopped = false
  const errors = []

  // An encoder that failed is closed for good: a new one takes its place, and the frames it
  // was working on are forgotten (their packets will never come out)
  function openEncoder() {
    const made = new window.AudioEncoder({
      output: (chunk) => {
        try {
          const bytes = new Uint8Array(chunk.byteLength)
          chunk.copyTo(bytes)
          onPacket(bytes, sent.shift())
        } catch (err) {
          report(err)
        }
      },
      error: (err) => {
        console.error('voice encoder:', err.message)
        if (made !== encoder || stopped) return
        sent.length = 0
        const now = Date.now()
        errors.push(now)
        while (errors.length && now - errors[0] > RETRY_WINDOW) errors.shift()
        if (errors.length >= RETRIES) {
          // Not going to work: say so, so the call isn't left looking live while it is silent
          onBroken?.(err)
          return
        }
        try {
          encoder = openEncoder()
        } catch (again) {
          report(again)
          onBroken?.(again)
        }
      }
    })
    made.configure({ ...OPUS, bitrate: BITRATE })
    encoder = made
    return made
  }

  try {
    await context.audioWorklet.addModule(workletUrl('capture.js'))
    capture = new window.AudioWorkletNode(context, 'capy-capture')
    context.createMediaStreamSource(stream).connect(capture)
    capture.connect(context.destination) // keeps the graph running; the worklet outputs silence
    openEncoder()
  } catch (err) {
    // No worklet, no encoder: let the context go instead of leaking it, and tell the caller
    if (encoder && encoder.state !== 'closed') encoder.close()
    context.close().catch(() => {})
    throw err
  }

  let time = 0 // µs, the timeline of what was encoded
  let seq = 0 // one per 20 ms: the receiver orders by it
  let paused = false
  const vad = createVad(onVoice)

  // One Opus frame out of samples. A piece shorter than a frame is padded with silence: the
  // packet still covers its 20 ms
  function encode(samples, frame) {
    if (encoder.state !== 'configured') return
    if (samples.length !== FRAME_SAMPLES) {
      const whole = new Float32Array(FRAME_SAMPLES)
      whole.set(samples.subarray(0, FRAME_SAMPLES))
      samples = whole
    }
    let audio = null
    try {
      audio = new window.AudioData({
        format: 'f32-planar',
        sampleRate: RATE,
        numberOfFrames: FRAME_SAMPLES,
        numberOfChannels: 1,
        timestamp: time,
        data: samples
      })
      time += FRAME_US
      encoder.encode(audio)
      sent.push(frame) // only once it is in: a frame refused would leave this list out of step
    } catch (err) {
      report(err) // a piece lost (the encoder closed under us): the next one goes on
    } finally {
      audio?.close()
    }
  }

  capture.port.onmessage = ({ data: samples }) => {
    if (encoder.state !== 'configured') return
    // One piece that throws (the detector, the transcript) must not take the rest of the call's
    // voice with it: the next 20 ms goes on
    try {
      // Muted, the detector still hears you: that's how the call says "You're muted"
      vad.push(samples)
      if (paused) return
      if (onSamples) onSamples(samples)
      encode(samples, { seq: (seq = (seq + 1) >>> 0), at: Date.now() >>> 0 })
    } catch (err) {
      report(err)
    }
  }

  return {
    // Muted: nothing goes out at all (and no transcript). The detector keeps listening here,
    // and starts over from not talking so the room isn't left seeing you speak
    setPaused(value) {
      if (value === paused) return
      paused = value
      vad.reset()
    },
    stop() {
      paused = true
      vad.reset()
      capture.port.onmessage = null
      stopped = true
      if (encoder.state !== 'closed') encoder.close()
      context.close().catch(() => {})
    }
  }
}

// Everyone else's voice in: createPlayer(onLevel) → { push(from, seq, at, bytes), useSpeaker(),
// tap(), close() }. onLevel(from, level) gets each person's level, 0 to 1, as their
// audio is played; it plays on the speaker picked in Audio & video (useSpeaker again after
// a change)
export async function createPlayer(onLevel) {
  const context = new window.AudioContext({ sampleRate: RATE })
  try {
    await useSpeaker(context)
    await context.audioWorklet.addModule(workletUrl('playback.js'))
  } catch (err) {
    context.close().catch(() => {}) // not left running with nothing to play it
    throw err
  }
  // A context that can't start (no audio device yet) is not a reason to lose the call
  context.resume().catch((err) => report(err))
  const people = new Map() // identity key -> { node, decoder, order, time, level, heardAt, … }
  let tap = null // every voice played, for a recording of the call

  function personFor(from) {
    let person = people.get(from)
    if (person) return person
    const node = new window.AudioWorkletNode(context, 'capy-playback')
    node.connect(context.destination)
    if (tap) node.connect(tap)
    // gaps: for each frame being decoded, how many lost frames came before it
    person = { node, time: 0, level: 0, heardAt: 0, delay: null, gaps: [], rebuiltAt: 0 }
    person.decoder = decoderFor(from, person)
    person.order = createReorder((bytes, lost) => play(from, person, bytes, lost))
    people.set(from, person)
    return person
  }

  // An Opus decoder of its own for one person. An error closes it for good (a frame the peer's
  // app sent badly, a hiccup of the codec): then a later frame builds a new one, so bad packets
  // cost a moment, not the person's voice for the rest of the call
  function decoderFor(from, person) {
    person.gaps = [] // the frames the one before was working on never come out
    const decoder = new window.AudioDecoder({
      output: (audio) => {
        try {
          const samples = new Float32Array(audio.numberOfFrames)
          audio.copyTo(samples, { planeIndex: 0, format: 'f32-planar' })
          // A lost frame plays as 20 ms of silence where it was, instead of pulling everything
          // after it 20 ms earlier and draining the jitter buffer
          const lost = person.gaps.shift() || 0
          const silence = samples.length
          for (let n = 0; n < lost; n++) person.node.port.postMessage(new Float32Array(silence))
          const target = levelOf(samples)
          person.level =
            target > person.level ? target : person.level + (target - person.level) * FALL
          onLevel(from, person.level)
          person.node.port.postMessage(samples, [samples.buffer])
        } catch (err) {
          report(err)
        } finally {
          audio.close()
        }
      },
      // a packet the decoder can't read closes it; a later frame makes a new one
      error: (err) => console.error('voice decoder:', err.message)
    })
    decoder.configure(OPUS)
    return decoder
  }

  // One frame of someone's voice, in order. A decoder an error closed is made again (at most once a
  // second, however many broken packets come), and one that fell MAX_AUDIO_QUEUE frames behind
  // skips frames instead of holding more
  function play(from, person, bytes, lost) {
    if (person.decoder.state === 'closed') {
      const now = Date.now()
      if (now - person.rebuiltAt < REBUILD_EVERY) return
      person.rebuiltAt = now
      try {
        person.decoder = decoderFor(from, person)
      } catch (err) {
        report(err)
        return
      }
    }
    if (person.decoder.decodeQueueSize > MAX_AUDIO_QUEUE) return
    try {
      person.decoder.decode(
        new window.EncodedAudioChunk({ type: 'key', timestamp: person.time, data: bytes })
      )
      if (person.gaps.length >= MAX_AUDIO_QUEUE * 2) person.gaps = [] // outputs that never came
      person.gaps.push(lost <= MAX_GAP ? lost : 0)
    } catch (err) {
      report(err) // refused: this frame is lost, the next goes on
    }
    person.time += FRAME_US
  }

  // Someone stopped sending (muted, left): let their level fall instead of freezing lit
  const quiet = setInterval(() => {
    try {
      const now = Date.now()
      for (const [from, person] of people) {
        if (person.level > 0 && now - person.heardAt > QUIET_AFTER) {
          person.level = 0
          onLevel(from, 0)
        }
      }
    } catch (err) {
      report(err)
    }
  }, 100)

  return {
    // A frame from `from`, as it came off the network
    push(from, seq, at, bytes) {
      const person = personFor(from)
      person.heardAt = Date.now()
      person.order.push(seq, bytes)
    },
    useSpeaker() {
      return useSpeaker(context)
    },
    // A stream of every voice it plays, mixed
    tap() {
      if (!tap) {
        tap = context.createMediaStreamDestination()
        for (const person of people.values()) person.node.connect(tap)
      }
      return tap.stream
    },
    close() {
      clearInterval(quiet)
      for (const person of people.values()) {
        person.order.close()
        if (person.decoder.state !== 'closed') person.decoder.close()
        person.node.disconnect()
      }
      people.clear()
      context.close().catch(() => {})
    }
  }
}

// Packets ride the pipe as JSON, so the bytes go as base64; the helpers live in base64.js and are
// re-exported here for the call view
export { toBase64, fromBase64 }
