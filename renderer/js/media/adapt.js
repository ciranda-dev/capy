// How a call's media gives way when the connection or this computer struggles. Pure, with no
// imports, so test/adapt.js runs it in Node and Bare. Every decision here is taken from what the
// app really measures (quality.js's level of a link, keyframe requests that came, the worker's
// event-loop lag that calllog.js reads); nothing here is shown as a number.
//
// - The video's bitrate (createRate): a camera starts at half of what it may send and climbs
//   while the link reads good and nobody asks for keyframes; it backs off when the link reads
//   poor or keyframes are asked for again and again (each ask is a frame of ours that someone
//   lost). The encoder is set again only now and then, so it isn't reconfigured every second.
// - Keyframes (keyDue): one asked for is sent, but no more than one every KEY_GAP_MS. Without
//   it a lossy link feeds itself: a lost fragment drops a frame, the receiver asks for a
//   keyframe, a keyframe is ten times a frame's datagrams in one burst, and the burst loses
//   more fragments.
// - The call struggling (createStrain): its link reads poor, or the worker's event loop runs
//   late. The AI jobs that only follow the call (the "so far", what the transcript suggests,
//   caption translation) wait while it does, so they don't take the computer the call needs.
// - A big call (shareFor): every device sends its camera to each person who takes it (a full
//   mesh, no server), so what it sends each of them shrinks as there are more of them: the
//   camera's whole send stays under CAMERA_SEND, with a smaller picture and fewer frames as each
//   one gets less; the screen likewise under SCREEN_SEND, keeping its size (text must stay
//   readable). Nobody taking it (alone, or off everyone's page): nothing is encoded at all. How
//   many take it is what the worker counts (presence.js `audience`), not a guess.

export const CAMERA_SEND = 2400000 // bits a second the camera sends everyone together, at most
export const SCREEN_SEND = 8000000 // and the shared screen
// The camera's picture for what each one gets, the most first: { bits, width, framerate }
export const CAMERA_STEPS = [
  { bits: 500000, width: 1280, framerate: 24 },
  { bits: 300000, width: 960, framerate: 20 },
  { bits: 200000, width: 640, framerate: 15 },
  { bits: 0, width: 480, framerate: 15 }
]

// What a track sends each of the `audience` people who take it ({ max, width, framerate }), from
// what it sends at best (CAMERA or SCREEN of camera.js: bitrate, min, maxWidth, framerate) and
// whether it is the screen. The bitrate's ceiling (createRate's max) is this `max`
export function shareFor(audience, options, { screen = false } = {}) {
  const n = Math.max(1, Number.isInteger(audience) ? audience : 1)
  const send = screen ? SCREEN_SEND : CAMERA_SEND
  const max = clamp(Math.floor(send / n), options.min, options.bitrate)
  if (screen) return { max, width: options.maxWidth, framerate: options.framerate }
  const step = CAMERA_STEPS.find((item) => max >= item.bits)
  return {
    max,
    width: Math.min(options.maxWidth, step.width),
    framerate: Math.min(options.framerate, step.framerate)
  }
}

// What a track sends at most `fps` frames a second, whatever its camera gives: many give 30,
// and every worker before the current one takes at most 60 frames of one person's camera in 2 s
// (presence.js MEDIA_IN), so a 30 fps camera lost frames there, each a frozen picture until the
// next keyframe. The frames go on a grid of 1/fps apart by when the camera took them: one goes
// once its slot is due (a frame up to PACE_EARLY of it early counts, the jitter of a camera at
// that very rate), so a camera at the rate loses none, and a faster one loses its extra frames
// evenly (30 → 24: one in five)
export const PACE_EARLY = 0.25 // of a slot

// createPace() → { take(now, fps) }: whether the frame read now goes to the encoder
export function createPace() {
  let due = null
  return {
    take(now, fps) {
      const step = 1000 / Math.max(1, fps)
      if (due !== null && due - now > 1000) due = null // a clock that went back starts again
      if (due !== null && now < due - step * PACE_EARLY) return false
      // the next slot; a late frame (a camera that paused) starts the grid again from itself
      due = due === null || now - due >= step ? now + step : due + step
      return true
    }
  }
}

export const RATE_STEP_MS = 2000 // the bitrate moves at most once every this long
export const RATE_SET_MS = 4000 // the encoder is set again at most this often
export const RATE_UP = 0.1 // of the range, per step up
export const RATE_DOWN = 0.7 // times the bitrate, per step down
export const RATE_ASKS = 2 // keyframes asked for in one step: our frames are being lost

// createRate({ start, min, max }) → { bitrate, ask(), cap(max), update(level, now) }. ask()
// counts a keyframe request; cap(max) moves the ceiling (a big call, shareFor), a lower one
// taking the bitrate down at once, and says whether it did (the encoder is set again);
// update(level, now), each second with the link's level ('good', 'fair', 'poor' or null), returns
// the bitrate to set the encoder to when it should change, else null
export function createRate({ start, min, max }) {
  let target = clamp(start, min, max)
  let applied = target
  let stepAt = null
  let setAt = null
  let asks = 0
  return {
    get bitrate() {
      return applied
    },
    ask() {
      asks++
    },
    cap(value) {
      max = Math.max(min, value)
      target = Math.min(target, max)
      if (applied <= max) return false
      applied = max
      return true
    },
    update(level, now) {
      if (stepAt === null) stepAt = now
      if (setAt === null) setAt = now
      if (now - stepAt < RATE_STEP_MS) return null
      stepAt = now
      const lossy = asks >= RATE_ASKS
      asks = 0
      const down = level === 'poor' || lossy
      if (down) target = Math.max(min, Math.round(target * RATE_DOWN))
      else if (level === 'good') target = Math.min(max, Math.round(target + (max - min) * RATE_UP))
      if (target === applied) return null
      // Down at once (the link needs it now), up only now and then
      if (!down && now - setAt < RATE_SET_MS) return null
      applied = target
      setAt = now
      return applied
    }
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

export const KEY_GAP_MS = 2000 // asked-for keyframes, at most one every this long

// Whether the frame now should be a keyframe: the first one, one every `keyEvery` frames, or
// one asked for once KEY_GAP_MS passed since the last keyframe (until then the ask waits)
export function keyDue({ wanted, sinceKey, keyEvery, lastKeyAt, now }) {
  if (lastKeyAt === null) return true
  if (sinceKey >= keyEvery) return true
  return wanted === true && now - lastKeyAt >= KEY_GAP_MS
}

export const STRAIN_LAG = 250 // ms late in a second: the worker isn't keeping up
export const STRAIN_HOLD = 30000 // ms the call counts as struggling after its last bad second

// createStrain() → { note({ level, lag }, now), strained(now), reset() }. note() each second of
// a call with your own link's level and the worker's lag (ms, or null)
export function createStrain() {
  let badAt = null
  return {
    note({ level = null, lag = null } = {}, now) {
      if (level === 'poor' || (Number.isFinite(lag) && lag > STRAIN_LAG)) badAt = now
    },
    strained(now) {
      return badAt !== null && now - badAt < STRAIN_HOLD
    },
    reset() {
      badAt = null
    }
  }
}
