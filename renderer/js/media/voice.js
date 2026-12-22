import { levelOf } from './mic.js'
import { createReorder } from './reorder.js'
import { createVad } from './vad.js'
import { useSpeaker } from './devices.js'
import { toBase64, fromBase64 } from './base64.js'
import { report } from '../safe.js'
import { MAX_AUDIO_QUEUE } from './guard.js'
import { connectDenoised } from './denoise.js'

const RATE = 48000
const FRAME_US = 20000
const FRAME_SAMPLES = 960
export const BITRATE = 32000
const QUIET_AFTER = 300
const FALL = 0.25
const REBUILD_EVERY = 1000
const MAX_GAP = 5
const FRESH = 200

const OPUS = { codec: 'opus', sampleRate: RATE, numberOfChannels: 1 }

const RETRIES = 3
const RETRY_WINDOW = 5000

function workletUrl(name) {
  return new URL('./worklets/' + name, import.meta.url)
}

export async function startSending(
  stream,
  onPacket,
  {
    onVoice = () => {},
    onSamples = null,
    onBroken = null,
    onSlow = null,
    bitrate = BITRATE,
    mixed = false
  } = {}
) {
  const context = new window.AudioContext({ sampleRate: RATE })
  let capture = null
  let encoder = null
  const sent = []
  let stopped = false
  const errors = []

  // WebCodecs closes an encoder that errors, so a new one replaces it and its pending frames are lost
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
        const now = performance.now()
        errors.push(now)
        while (errors.length && now - errors[0] > RETRY_WINDOW) errors.shift()
        if (errors.length >= RETRIES) {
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
    made.configure({ ...OPUS, bitrate })
    encoder = made
    return made
  }

  try {
    await context.audioWorklet.addModule(workletUrl('capture.js'))
    // mixed: a shared screen's stereo sound goes down to mono, not just its left side
    const options = mixed ? { channelCount: 1, channelCountMode: 'explicit' } : undefined
    capture = new window.AudioWorkletNode(context, 'capy-capture', options)
    const source = context.createMediaStreamSource(stream)
    // noise suppression would cut the music and voices of a shared screen's sound
    if (mixed) source.connect(capture)
    else await connectDenoised(context, source, capture, { onSlow })
    capture.connect(context.destination)
    openEncoder()
  } catch (err) {
    if (encoder && encoder.state !== 'closed') encoder.close()
    context.close().catch(() => {})
    throw err
  }

  let time = 0
  let seq = 0
  let paused = false
  const vad = createVad(onVoice)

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
      sent.push(frame)
    } catch (err) {
      report(err)
    } finally {
      audio?.close()
    }
  }

  capture.port.onmessage = ({ data: samples }) => {
    if (encoder.state !== 'configured') return
    try {
      vad.push(samples)
      if (paused) return
      if (onSamples) onSamples(samples)
      encode(samples, { seq: (seq = (seq + 1) >>> 0), at: Date.now() >>> 0 })
    } catch (err) {
      report(err)
    }
  }

  return {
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

export async function createPlayer(onLevel) {
  const context = new window.AudioContext({ sampleRate: RATE })
  try {
    await useSpeaker(context)
    await context.audioWorklet.addModule(workletUrl('playback.js'))
  } catch (err) {
    context.close().catch(() => {})
    throw err
  }
  context.resume().catch((err) => report(err))
  const people = new Map()
  let tap = null

  function personFor(from) {
    let person = people.get(from)
    if (person) return person
    const node = new window.AudioWorkletNode(context, 'capy-playback')
    node.connect(context.destination)
    if (tap) node.connect(tap)
    person = {
      node,
      time: 0,
      level: 0,
      heardAt: -Infinity,
      delay: null,
      gaps: [],
      last: null,
      lastAt: -Infinity,
      rebuiltAt: -Infinity
    }
    person.decoder = decoderFor(from, person)
    person.order = createReorder((bytes, lost) => play(from, person, bytes, lost))
    people.set(from, person)
    return person
  }

  function decoderFor(from, person) {
    person.gaps = []
    const decoder = new window.AudioDecoder({
      output: (audio) => {
        try {
          const samples = new Float32Array(audio.numberOfFrames)
          audio.copyTo(samples, { planeIndex: 0, format: 'f32-planar' })
          const lost = person.gaps.shift() || 0
          const recent =
            person.last?.length === samples.length && performance.now() - person.lastAt < FRESH
          for (let n = 0; n < lost; n++) {
            const fill = recent ? concealed(person.last, n, lost) : new Float32Array(samples.length)
            person.node.port.postMessage(fill, [fill.buffer])
          }
          if (person.last?.length !== samples.length) person.last = new Float32Array(samples.length)
          person.last.set(samples)
          person.lastAt = performance.now()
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
      error: (err) => console.error('voice decoder:', err.message)
    })
    decoder.configure(OPUS)
    return decoder
  }

  function play(from, person, bytes, lost) {
    if (person.decoder.state === 'closed') {
      const now = performance.now()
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
      if (person.gaps.length >= MAX_AUDIO_QUEUE * 2) person.gaps = []
      person.gaps.push(lost <= MAX_GAP ? lost : 0)
    } catch (err) {
      report(err)
    }
    person.time += FRAME_US
  }

  const quiet = setInterval(() => {
    try {
      const now = performance.now()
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
    push(from, seq, at, bytes) {
      const person = personFor(from)
      person.heardAt = performance.now()
      person.order.push(seq, bytes)
    },
    useSpeaker() {
      return useSpeaker(context)
    },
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

// a lost frame plays the last one heard back and forth from where it ended, fading out over the gap, not silence
export function concealed(last, index, count) {
  const out = new Float32Array(last.length)
  const from = 1 - index / count
  const to = 1 - (index + 1) / count
  for (let i = 0; i < out.length; i++) {
    const at = index % 2 === 0 ? last.length - 1 - i : i
    out[i] = last[at] * (from + ((to - from) * i) / out.length)
  }
  return out
}

export { toBase64, fromBase64 }
