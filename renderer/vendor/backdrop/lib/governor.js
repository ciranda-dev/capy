// How the effect keeps up, measured on every frame and never guessed: the time each frame took,
// the quality level that follows from it, and when to stop (fail closed). Pure: the clock is
// passed in.
//
// Levels (BLUR-MODULE-PLAN §3): 0 full, 1 no edge refinement, 2 the model every other frame,
// 3 a smaller blur. Down one level while the frames of the last WINDOW_MS take more than
// STEP_DOWN_MS at p95; up one after STEADY_MS without that. Failed ('slow') once the frames have
// been slower than FAIL_FPS allows for FAIL_AFTER_MS without a break.

export const WINDOW_MS = 2000
export const STEP_DOWN_MS = 25
export const STEADY_MS = 30000
export const FAIL_FPS = 12
export const FAIL_AFTER_MS = 5000
export const CHECK_MS = 50 // the first check's verdict: slower than this at p95 is too slow
export const MAX_LEVEL = 3
const MIN_SAMPLES = 8 // a level isn't changed on fewer frames than this

export function percentile(values, p) {
  if (!values.length) return null
  const sorted = Float64Array.from(values).sort()
  const at = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[at]
}

export function round(ms) {
  return ms === null ? null : Math.round(ms * 10) / 10
}

export function createGovernor({
  windowMs = WINDOW_MS,
  stepDownMs = STEP_DOWN_MS,
  steadyMs = STEADY_MS,
  failFps = FAIL_FPS,
  failAfterMs = FAIL_AFTER_MS,
  maxLevel = MAX_LEVEL,
  adapt = true
} = {}) {
  const samples = [] // { at, ms }
  let level = 0
  let changedAt = null
  let slowSince = null
  let lastSlowAt = null
  let failed = null
  let processed = 0
  let dropped = 0

  function trim(now) {
    while (samples.length && now - samples[0].at > windowMs) samples.shift()
  }

  function p95() {
    return percentile(
      samples.map((s) => s.ms),
      95
    )
  }

  return {
    get level() {
      return level
    },
    get failed() {
      return failed
    },
    // A frame went out after `ms` of work
    record(ms, now) {
      processed++
      samples.push({ at: now, ms })
      trim(now)
      if (changedAt === null) changedAt = now
      const slow = p95()
      // too slow for FAIL_FPS: counted from the first such frame, forgiven by the first fast one
      if (slow > 1000 / failFps) {
        if (slowSince === null) slowSince = now
        if (now - slowSince >= failAfterMs) failed = 'slow'
      } else {
        slowSince = null
      }
      if (!adapt || samples.length < MIN_SAMPLES) return
      if (slow > stepDownMs) {
        lastSlowAt = now
        if (level < maxLevel && now - changedAt >= windowMs) {
          level++
          changedAt = now
          samples.length = 0 // the next decision is on frames drawn at the new level
        }
      } else if (level > 0 && now - Math.max(changedAt, lastSlowAt ?? changedAt) >= steadyMs) {
        level--
        changedAt = now
      }
    },
    // A frame came in and didn't go out
    drop() {
      dropped++
    },
    stats(now) {
      trim(now)
      const values = samples.map((s) => s.ms)
      const span = samples.length > 1 ? samples[samples.length - 1].at - samples[0].at : 0
      return {
        level,
        p50: round(percentile(values, 50)),
        p95: round(percentile(values, 95)),
        fps: span > 0 ? Math.round(((samples.length - 1) * 10000) / span) / 10 : null,
        processed,
        dropped
      }
    },
    // Start over (a new camera, the effect turned on again)
    reset() {
      samples.length = 0
      level = 0
      changedAt = null
      slowSince = null
      lastSlowAt = null
      failed = null
    }
  }
}

// The first check on a camera (2 s by default): collects each frame's time, then says whether
// this computer keeps up. → { add(ms, now), done(now), verdict() }
export function createCheck({ durationMs = 2000, limitMs = CHECK_MS } = {}) {
  const values = []
  let start = null
  return {
    add(ms, now) {
      if (start === null) start = now
      values.push(ms)
    },
    done(now) {
      return start !== null && now - start >= durationMs && values.length > 0
    },
    verdict() {
      const p95 = percentile(values, 95)
      return {
        ok: p95 !== null && p95 <= limitMs,
        p50: round(percentile(values, 50)),
        p95: round(p95),
        frames: values.length
      }
    }
  }
}
