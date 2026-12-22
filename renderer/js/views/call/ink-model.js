export const TRAIL_FOR = 1200
export const SEND_EVERY = 50
// the worker's MAX_INK_POINTS
export const MAX_POINTS = 64
const KEEP_FOR = 3000
const FADE_FOR = 1000
const STALE_FOR = 10000
const MAX_LINE = 4000
const MAX_LINES = 200

export function createInk() {
  return { lines: new Map(), lasers: new Map() }
}

export function applyInk(state, from, ink, now = performance.now()) {
  if (ink.kind === 'clear') {
    for (const [key, line] of state.lines) {
      if (from === ink.screen || line.from === from) state.lines.delete(key)
    }
    return
  }
  if (ink.kind === 'laser') {
    const trail = (state.lasers.get(from) || []).filter((p) => now - p.at < TRAIL_FOR)
    trail.push({ point: ink.point, at: now })
    state.lasers.set(from, trail.slice(-60))
    return
  }
  const key = from + '/' + ink.id
  let line = state.lines.get(key)
  if (!line) {
    const theirs = [...state.lines].filter(([, other]) => other.from === from)
    if (theirs.length >= MAX_LINES) state.lines.delete(theirs[0][0])
    line = { from, points: [], pinned: ink.pinned, endedAt: null, seenAt: now }
    state.lines.set(key, line)
  }
  if (line.endedAt !== null) return
  line.points.push(...ink.points.slice(0, MAX_LINE - line.points.length))
  line.seenAt = now
  if (ink.end) line.endedAt = now
}

export function inkNow(state, now = performance.now()) {
  const lines = []
  for (const [key, line] of state.lines) {
    const ended = line.endedAt ?? (now - line.seenAt > STALE_FOR ? line.seenAt + STALE_FOR : null)
    const age = ended === null || line.pinned ? 0 : now - ended - KEEP_FOR
    if (age >= FADE_FOR) {
      state.lines.delete(key)
      continue
    }
    lines.push({ from: line.from, points: line.points, opacity: age > 0 ? 1 - age / FADE_FOR : 1 })
  }
  const lasers = []
  for (const [from, trail] of state.lasers) {
    const fresh = trail.filter((p) => now - p.at < TRAIL_FOR)
    if (fresh.length === 0) {
      state.lasers.delete(from)
      continue
    }
    state.lasers.set(from, fresh)
    lasers.push({ from, trail: fresh })
  }
  const moving = lasers.length > 0 || [...state.lines.values()].some((line) => !line.pinned)
  return { lines, lasers, moving }
}

export function inkPieces(points) {
  const pieces = []
  for (let i = 0; i < points.length || pieces.length === 0; i += MAX_POINTS) {
    pieces.push(points.slice(i, i + MAX_POINTS))
  }
  return pieces
}

export function nearPoint(x, y) {
  const near = (n) => Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000
  return [near(x), near(y)]
}
