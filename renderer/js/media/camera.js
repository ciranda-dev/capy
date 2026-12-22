import { openCameraStream } from './devices.js'
import { withBackground } from './backdrop.js'
import { report } from '../safe.js'
import { createPace, createRate, keyDue, shareFor, RATE_SET_MS } from './adapt.js'
import { decodable, MAX_SIDE, MAX_VIDEO_QUEUE } from './guard.js'

export const CAMERA = {
  bitrate: 600000,
  start: 300000,
  min: 150000,
  framerate: 24,
  keyEvery: 72,
  maxWidth: 1280
}
export const SCREEN = {
  bitrate: 2500000,
  start: 1200000,
  min: 500000,
  framerate: 10,
  keyEvery: 30,
  maxWidth: 1920
}
const ASK_EVERY = 1000
const RETRIES = 3
const RETRY_WINDOW = 5000

export async function openCamera({ background, still = false } = {}) {
  const stream = await openCameraStream({ still })
  try {
    return await withBackground(stream, background)
  } catch (err) {
    for (const track of stream.getTracks()) track.stop()
    throw err
  }
}

export async function openScreen({ sound = false } = {}) {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 10 } },
    audio: sound ? { restrictOwnAudio: true } : false
  })
  const [track] = stream.getVideoTracks()
  track.contentHint = 'detail'
  return stream
}

// close every VideoFrame, or Chromium warns on GC and a long call holds the memory
export function startVideo(stream, onFrame, options = CAMERA, { onBroken = null } = {}) {
  const { bitrate: max, keyEvery } = options
  const rate = createRate({ start: options.start ?? max, min: options.min ?? max, max })
  const screen = options === SCREEN
  let maxWidth = options.maxWidth
  let framerate = options.framerate
  let picked = null
  let idle = false
  const pace = createPace()
  const [track] = stream.getVideoTracks()
  const source = track.clone()
  let reader
  try {
    reader = new window.MediaStreamTrackProcessor({ track: source }).readable.getReader()
  } catch (err) {
    source.stop()
    throw err
  }
  let encoder = null
  let size = null
  let sinceKey = 0
  let lastKeyAt = null
  let wantKey = false
  let stopped = false
  let broken = false
  const errors = []
  const counts = { read: 0, encoded: 0, dropped: 0, since: performance.now() }

  function openEncoder() {
    const made = new window.VideoEncoder({
      output: (chunk) => {
        counts.encoded++
        try {
          const bytes = new Uint8Array(chunk.byteLength)
          chunk.copyTo(bytes)
          onFrame(bytes, chunk.type === 'key')
        } catch (err) {
          report(err)
        }
      },
      error: (err) => {
        console.error('video encoder:', err.message)
        if (made !== encoder || stopped) return
        const now = performance.now()
        errors.push(now)
        while (errors.length && now - errors[0] > RETRY_WINDOW) errors.shift()
        if (errors.length >= RETRIES) {
          broken = true
          source.stop()
          onBroken?.(err)
          return
        }
        size = null
        encoder = null
      }
    })
    return made
  }

  function configure() {
    encoder.configure({
      codec: 'vp8',
      ...size,
      bitrate: rate.bitrate,
      framerate,
      latencyMode: 'realtime'
    })
  }
  ;(async () => {
    for (;;) {
      const { value: frame, done } = await reader.read()
      if (done) break
      try {
        if (stopped || broken) continue
        counts.read++
        if (idle && !wantKey) continue
        // paced by capture time: frames the loop reads late come bunched up
        const takenAt = Number.isFinite(frame.timestamp)
          ? frame.timestamp / 1000
          : performance.now()
        if (!pace.take(takenAt, framerate)) continue
        if (!encoder || encoder.state === 'closed') {
          encoder = openEncoder()
          size = null
        }
        if (encoder.encodeQueueSize > 2) {
          counts.dropped++
          continue
        }
        const next = fit(frame.displayWidth, frame.displayHeight, maxWidth)
        if (!size || next.width !== size.width || next.height !== size.height) {
          size = next
          configure()
          lastKeyAt = null
        }
        const now = performance.now()
        const keyFrame = keyDue({ wanted: wantKey, sinceKey, keyEvery, lastKeyAt, now })
        if (keyFrame) {
          wantKey = false
          sinceKey = 0
          lastKeyAt = now
        }
        encoder.encode(frame, { keyFrame })
        sinceKey++
      } catch (err) {
        counts.dropped++
        report(err)
        size = null
      } finally {
        frame.close()
      }
    }
  })().catch(() => {})

  return {
    requestKeyframe() {
      wantKey = true
      if (idle) lastKeyAt = null
      idle = false
      rate.ask()
    },
    noteLink(level) {
      const next = rate.update(level ?? null, performance.now())
      if (next !== null && size && encoder?.state === 'configured') configure()
    },
    noteAudience(count) {
      if (!Number.isInteger(count) || count < 0) return
      const was = idle
      idle = count === 0
      if (was && !idle) lastKeyAt = null
      const share = shareFor(count, options, { screen })
      if (rate.cap(share.max) && size && encoder?.state === 'configured') configure()
      if (share.width === maxWidth && share.framerate === framerate) {
        picked = null
        return
      }
      const now = performance.now()
      if (!picked || picked.width !== share.width || picked.framerate !== share.framerate) {
        picked = { ...share, since: now }
        return
      }
      if (now - picked.since < RATE_SET_MS) return
      maxWidth = picked.width
      framerate = picked.framerate
      picked = null
      size = null
    },
    take() {
      const now = performance.now()
      const out = {
        read: counts.read,
        encoded: counts.encoded,
        dropped: counts.dropped,
        ms: Math.round(now - counts.since)
      }
      counts.read = 0
      counts.encoded = 0
      counts.dropped = 0
      counts.since = now
      return out
    },
    stop() {
      stopped = true
      source.stop()
      if (encoder && encoder.state !== 'closed') encoder.close()
    }
  }
}

export function createVideoPlayer(askKeyframe, { className = 'call__video', onSize = null } = {}) {
  const people = new Map()

  function personFor(from) {
    let person = people.get(from)
    if (person) return person
    const canvas = document.createElement('canvas')
    canvas.className = className
    person = {
      canvas,
      context: canvas.getContext('2d'),
      seq: null,
      waitKey: true,
      askedAt: -Infinity
    }
    person.decoder = decoderFor(from, person)
    people.set(from, person)
    return person
  }

  function decoderFor(from, person) {
    const made = new window.VideoDecoder({
      output: (frame) => {
        try {
          person.height = frame.displayHeight
          const { width, height } = person.canvas
          if (canvas(person, frame)) {
            person.context?.drawImage(frame, 0, 0)
            if (onSize && (person.canvas.width !== width || person.canvas.height !== height)) {
              onSize(from, person.canvas.width, person.canvas.height)
            }
          }
        } catch (err) {
          report(err)
        } finally {
          frame.close()
        }
      },
      error: (err) => {
        console.error('camera decoder:', err.message)
        if (person.decoder !== made) return
        reset(from, person)
      }
    })
    made.configure({ codec: 'vp8' })
    return made
  }

  function canvas(person, frame) {
    const { displayWidth: width, displayHeight: height } = frame
    if (width > MAX_SIDE || height > MAX_SIDE) return false
    if (person.canvas.width !== width || person.canvas.height !== height) {
      person.canvas.width = width
      person.canvas.height = height
    }
    return true
  }

  function reset(from, person) {
    person.waitKey = true
    const closed = person.decoder.state === 'closed'
    const now = performance.now()
    if (closed && !person.forgotten && now - (person.rebuiltAt ?? -Infinity) >= ASK_EVERY) {
      person.rebuiltAt = now
      try {
        person.decoder = decoderFor(from, person)
      } catch (err) {
        report(err)
      }
    }
    ask(from, person)
  }

  function ask(from, person) {
    const now = performance.now()
    if (now - person.askedAt < ASK_EVERY) return
    person.askedAt = now
    askKeyframe(from)
  }

  return {
    heightOf(from) {
      return people.get(from)?.height ?? null
    },
    push(from, seq, key, bytes) {
      const person = personFor(from)
      if (person.seq !== null) {
        const step = (seq - person.seq) | 0
        if (step <= 0 && !key) return
        if (step > 1) person.waitKey = true
      }
      person.seq = seq
      if (person.waitKey && !key) {
        ask(from, person)
        return
      }
      if (!decodable(bytes, key) || person.decoder.decodeQueueSize > MAX_VIDEO_QUEUE) {
        person.waitKey = true
        ask(from, person)
        return
      }
      if (person.decoder.state !== 'configured') {
        reset(from, person)
        if (!key || person.decoder.state !== 'configured') return
      }
      person.waitKey = false
      try {
        person.decoder.decode(
          new window.EncodedVideoChunk({
            type: key ? 'key' : 'delta',
            timestamp: seq * 1000,
            data: bytes
          })
        )
      } catch (err) {
        report(err)
        reset(from, person)
      }
    },
    canvasFor(from) {
      return personFor(from).canvas
    },
    forget(from) {
      const person = people.get(from)
      if (!person) return
      person.forgotten = true
      if (person.decoder.state !== 'closed') person.decoder.close()
      people.delete(from)
    },
    close() {
      for (const person of people.values()) {
        person.forgotten = true
        if (person.decoder.state !== 'closed') person.decoder.close()
      }
      people.clear()
    }
  }
}

function fit(width, height, maxWidth) {
  const scale = Math.min(1, maxWidth / width)
  return { width: even(width * scale), height: even(height * scale) }
}

function even(value) {
  return Math.max(2, Math.round(value / 2) * 2)
}
