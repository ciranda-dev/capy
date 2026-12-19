export const CAMERA_SEND = 2400000
export const SCREEN_SEND = 8000000
export const CAMERA_STEPS = [
  { bits: 500000, width: 1280, framerate: 24 },
  { bits: 300000, width: 960, framerate: 20 },
  { bits: 200000, width: 640, framerate: 15 },
  { bits: 0, width: 480, framerate: 15 }
]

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

export const PACE_EARLY = 0.25

export function createPace() {
  let due = null
  return {
    take(now, fps) {
      const step = 1000 / Math.max(1, fps)
      if (due !== null && due - now > 1000) due = null
      if (due !== null && now < due - step * PACE_EARLY) return false
      due = due === null || now - due >= step ? now + step : due + step
      return true
    }
  }
}

export const RATE_STEP_MS = 2000
export const RATE_SET_MS = 4000
export const RATE_UP = 0.1
export const RATE_DOWN = 0.7
export const RATE_ASKS = 2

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

export const KEY_GAP_MS = 2000 // asked-for keyframes are capped: on a lossy link each burst loses fragments and asks for more

export function keyDue({ wanted, sinceKey, keyEvery, lastKeyAt, now }) {
  if (lastKeyAt === null) return true
  if (sinceKey >= keyEvery) return true
  return wanted === true && now - lastKeyAt >= KEY_GAP_MS
}

export const STRAIN_LAG = 250
export const STRAIN_HOLD = 30000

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
