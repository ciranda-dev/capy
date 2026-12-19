// The camera in a call, and a shared screen, in the renderer like the voice: the track is read frame by frame
// (MediaStreamTrackProcessor), encoded as VP8 with WebCodecs and handed out whole; the worker cuts each frame into
// datagrams (presence.js). Frames are decoded and drawn on a canvas each person's tile shows. A frame lost would
// smear every frame after it, so after a gap the player skips to the next keyframe and asks the sender for one.
// Not covered by the Pear docs.
import { openCameraStream } from './devices.js'
import { withBackground } from './backdrop.js'
import { report } from '../safe.js'
import { createPace, createRate, keyDue, shareFor, RATE_SET_MS } from './adapt.js'
import { decodable, MAX_SIDE, MAX_VIDEO_QUEUE } from './guard.js'

// How each track is sent. A face: up to 1280 px wide at 24 frames a second, a keyframe at least every 3 s so a
// call heals by itself. A screen: text must stay readable and motion matters less, so up to 1920 px wide, 10
// frames a second, more bits. The bitrate (adapt.js) starts at `start`, climbs to `bitrate` on a good link and
// backs off to `min` on a poor one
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
const ASK_EVERY = 1000 // ms between keyframe requests to one sender
const RETRIES = 3 // errors of one codec inside RETRY_WINDOW ms: it is given up on
const RETRY_WINDOW = 5000

// The camera alone (the microphone is opened apart, mic.js), for a call or its lobby. With a background effect
// picked, the stream it draws (media/backdrop.js), whose track ends with the camera's. An effect that can't run
// here throws, and the camera is let go rather than sent as it is
export async function openCamera(background) {
  const stream = await openCameraStream()
  try {
    return await withBackground(stream, background)
  } catch (err) {
    for (const track of stream.getTracks()) track.stop()
    throw err
  }
}

// A screen or a window to share: the one picked in macOS's picker (15 and later), or in
// Capy's, which main hands to this getDisplayMedia (electron/screen.js). No sound
export async function openScreen() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 10 } },
    audio: false
  })
  const [track] = stream.getVideoTracks()
  track.contentHint = 'detail' // sharp text over smooth motion
  return stream
}

// Your camera or screen out: startVideo(stream, onFrame, CAMERA | SCREEN) → { requestKeyframe(), noteLink(level),
// noteAudience(count), take(), stop() }. onFrame(bytes, key) gets each encoded frame (key: a keyframe). The
// encoder follows the frames' size (a shared window can be resized) and its bitrate follows the link (noteLink,
// each second, the worst link in the call) and how many people take it (noteAudience, each second): what each gets
// shrinks as there are more (adapt.js shareFor), held for RATE_SET_MS so it doesn't flap, and with nobody taking
// it nothing is encoded until someone does, who gets a keyframe first
//
// Every VideoFrame read is closed, or Chromium warns of it being garbage collected and a long call holds the
// memory. The frames are read from a clone of the track that is this sender's own: stop() ends it, so the stream
// closes after the frames already queued, which the loop reads and closes (cancelling the reader would drop them
// unclosed). The same when the encoder is given up on.
//
// take() says what the track did since the last take(), for the call's diagnostics (workers/lib/calllog.js): {
// read, encoded, dropped, ms }; dropped counts frames the encoder was behind on or refused, not the ones a big
// call or nobody watching leaves out on purpose
export function startVideo(stream, onFrame, options = CAMERA, { onBroken = null } = {}) {
  const { bitrate: max, keyEvery } = options
  const rate = createRate({ start: options.start ?? max, min: options.min ?? max, max })
  const screen = options === SCREEN
  let maxWidth = options.maxWidth // smaller in a big call (noteAudience)
  let framerate = options.framerate
  let picked = null // { width, framerate, since } of a picture waiting to hold before it's used
  let idle = false // nobody takes it: nothing is encoded
  const pace = createPace() // at most `framerate` frames a second go to the encoder (adapt.js)
  const [track] = stream.getVideoTracks()
  const source = track.clone()
  let reader
  try {
    reader = new window.MediaStreamTrackProcessor({ track: source }).readable.getReader()
  } catch (err) {
    source.stop() // no processor for it: the clone goes, and the caller hears why
    throw err
  }
  let encoder = null
  let size = null // { width, height } the encoder is set to
  let sinceKey = 0 // frames since the last keyframe
  let lastKeyAt = null // when the last keyframe was asked of the encoder
  let wantKey = false
  let stopped = false
  let broken = false
  const errors = []
  const counts = { read: 0, encoded: 0, dropped: 0, since: Date.now() }

  // An encoder that reported an error is closed for good: a new one takes its place on the next
  // frame (size = null configures it, and starts with a keyframe). One that keeps failing
  // (RETRIES errors in RETRY_WINDOW ms) is given up on, and the caller is told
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
        const now = Date.now()
        errors.push(now)
        while (errors.length && now - errors[0] > RETRY_WINDOW) errors.shift()
        if (errors.length >= RETRIES) {
          broken = true
          source.stop() // nothing is encoded any more: what is queued is read out and closed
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
    // Until the stream ends (the clone stopped, or the track ended), so that every frame that
    // came is closed, also those read after stop()
    for (;;) {
      const { value: frame, done } = await reader.read()
      if (done) break
      try {
        if (stopped || broken) continue
        counts.read++
        if (idle && !wantKey) continue
        // At most `framerate` a second, evenly, whatever the camera gives (a camera at 30 sent 30: more than the workers
        // take), and fewer in a big call: left out on purpose, neither encoded nor dropped
        // (by when the camera took the frame: frames the loop reads late come bunched up)
        const takenAt = Number.isFinite(frame.timestamp) ? frame.timestamp / 1000 : Date.now()
        if (!pace.take(takenAt, framerate)) continue
        if (!encoder || encoder.state === 'closed') {
          encoder = openEncoder()
          size = null
        }
        // Behind (a slow machine, or a window Chromium throttles): drop the frame rather than
        // fall further behind
        if (encoder.encodeQueueSize > 2) {
          counts.dropped++
          continue
        }
        const next = fit(frame.displayWidth, frame.displayHeight, maxWidth)
        if (!size || next.width !== size.width || next.height !== size.height) {
          size = next
          configure()
          lastKeyAt = null // a new size starts with a keyframe
        }
        const now = Date.now()
        const keyFrame = keyDue({ wanted: wantKey, sinceKey, keyEvery, lastKeyAt, now })
        if (keyFrame) {
          wantKey = false
          sinceKey = 0
          lastKeyAt = now
        }
        encoder.encode(frame, { keyFrame })
        sinceKey++
      } catch (err) {
        // A frame that can't be encoded (a size the codec refuses, a closed encoder): this
        // one is lost, the next goes on, and the encoder starts over if it was closed
        counts.dropped++
        report(err)
        size = null
      } finally {
        frame.close()
      }
    }
  })().catch(() => {}) // the track ended or the reader was cancelled

  return {
    // Someone lost a frame: a keyframe goes soon (at most one every KEY_GAP_MS, adapt.js)
    requestKeyframe() {
      wantKey = true
      // Someone takes it again after nobody did: it goes on from a keyframe at once
      if (idle) lastKeyAt = null
      idle = false
      rate.ask()
    },
    // Each second of the call: the level of its worst link. The bitrate follows it
    noteLink(level) {
      const next = rate.update(level ?? null, Date.now())
      if (next !== null && size && encoder?.state === 'configured') configure()
    },
    // Each second of the call: how many take this track now
    noteAudience(count) {
      if (!Number.isInteger(count) || count < 0) return
      const was = idle
      idle = count === 0
      if (was && !idle) lastKeyAt = null // nothing went for a while: a keyframe first
      const share = shareFor(count, options, { screen })
      if (rate.cap(share.max) && size && encoder?.state === 'configured') configure()
      if (share.width === maxWidth && share.framerate === framerate) {
        picked = null
        return
      }
      const now = Date.now()
      if (!picked || picked.width !== share.width || picked.framerate !== share.framerate) {
        picked = { ...share, since: now }
        return
      }
      if (now - picked.since < RATE_SET_MS) return
      maxWidth = picked.width
      framerate = picked.framerate
      picked = null
      size = null // set again on the next frame, which is a keyframe
    },
    // What it did since the last take(), and the ms that covers
    take() {
      const now = Date.now()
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
      source.stop() // the stream closes after what it holds, which the loop reads and closes
      if (encoder && encoder.state !== 'closed') encoder.close()
    }
  }
}

// Everyone else's camera (or shared screen) in: createVideoPlayer(askKeyframe, { className, onSize }) → {
// push(from, seq, key, bytes), canvasFor(from), heightOf(from), forget(from), close() }. askKeyframe(from) asks a
// sender for a keyframe; canvasFor(from) is the canvas their frames are drawn on, the same for as long as their
// camera stays on. One player per track. onSize(from, width, height) is called once per size change (the first
// frame, a phone turned, a window resized), after that frame is drawn
export function createVideoPlayer(askKeyframe, { className = 'call__video', onSize = null } = {}) {
  const people = new Map() // identity key -> { decoder, canvas, context, seq, waitKey, askedAt }

  function personFor(from) {
    let person = people.get(from)
    if (person) return person
    const canvas = document.createElement('canvas')
    canvas.className = className
    person = { canvas, context: canvas.getContext('2d'), seq: null, waitKey: true, askedAt: 0 }
    person.decoder = decoderFor(from, person)
    people.set(from, person)
    return person
  }

  // A decoder that reported an error is closed for good, so it can't be reused: the person keeps
  // their canvas (the tile shows that very one) and gets a new decoder, which starts at the next
  // keyframe
  function decoderFor(from, person) {
    const made = new window.VideoDecoder({
      output: (frame) => {
        try {
          person.height = frame.displayHeight // what the call's connection card says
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
        reset(from, person) // a broken stream: start over at the next keyframe
      }
    })
    made.configure({ codec: 'vp8' })
    return made
  }

  // The tile's canvas takes the frame's size (never one past what the guard lets in)
  function canvas(person, frame) {
    const { displayWidth: width, displayHeight: height } = frame
    if (width > MAX_SIDE || height > MAX_SIDE) return false
    if (person.canvas.width !== width || person.canvas.height !== height) {
      person.canvas.width = width
      person.canvas.height = height
    }
    return true
  }

  // A decoder an error closed is made again for the same person (at most once every
  // ASK_EVERY, however many broken frames they send), so their tile keeps its canvas and the
  // next keyframe shows on it
  function reset(from, person) {
    person.waitKey = true
    const closed = person.decoder.state === 'closed'
    const now = Date.now()
    if (closed && !person.forgotten && now - (person.rebuiltAt || 0) >= ASK_EVERY) {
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
    const now = Date.now()
    if (now - person.askedAt < ASK_EVERY) return
    person.askedAt = now
    askKeyframe(from)
  }

  return {
    // The height of the last frame decoded from `from`, or null before one
    heightOf(from) {
      return people.get(from)?.height ?? null
    },
    // A whole frame from `from`. Older than the last one: dropped. After a gap, or before the
    // first keyframe, only a keyframe can be decoded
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
      // A keyframe of a size no app sends is never decoded, and a decoder that fell
      // behind skips to the next keyframe instead of holding more frames
      if (!decodable(bytes, key) || person.decoder.decodeQueueSize > MAX_VIDEO_QUEUE) {
        person.waitKey = true
        ask(from, person)
        return
      }
      if (person.decoder.state !== 'configured') {
        // Closed by an error: a new decoder takes its place, and only a keyframe starts it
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
        // A frame the decoder refuses (it closed meanwhile): start over at the next keyframe
        report(err)
        reset(from, person)
      }
    },
    canvasFor(from) {
      return personFor(from).canvas
    },
    // Their camera went off: the next time it comes on starts at a keyframe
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

// The frame's size, no wider than maxWidth, its shape kept, in even numbers (VP8's rule)
function fit(width, height, maxWidth) {
  const scale = Math.min(1, maxWidth / width)
  return { width: even(width * scale), height: even(height * scale) }
}

function even(value) {
  return Math.max(2, Math.round(value / 2) * 2)
}
