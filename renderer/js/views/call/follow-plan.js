export const CATCHUP_MIN_MS = 90 * 1000
export const CATCHUP_MIN_WORDS = 60
export const LIVE_EVERY_MS = 3 * 60 * 1000
export const LIVE_MIN_WORDS = 30
export const LIVE_BACKOFF = 8
export const LIVE_NOW_MS = 20 * 1000

const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const WORD_BREAKS = new Intl.Segmenter(undefined, { granularity: 'word' })

export function wordsOf(text) {
  const pieces = typeof text === 'string' ? text.trim().match(/\S+/g) : null
  let count = 0
  for (const piece of pieces || []) {
    if (!NO_SPACES.test(piece)) {
      count++
      continue
    }
    for (const part of WORD_BREAKS.segment(piece)) if (part.isWordLike) count++
  }
  return count
}

export function spokenOf(segments, { fromMs = 0, upToMs = Infinity } = {}) {
  if (!Array.isArray(segments)) return []
  return segments
    .filter((segment) => {
      return (
        typeof segment?.text === 'string' &&
        segment.text.trim() !== '' &&
        Number.isFinite(segment.startMs) &&
        segment.startMs >= fromMs &&
        segment.startMs < upToMs
      )
    })
    .sort((a, b) => a.startMs - b.startMs)
}

export function catchUpPlan({ segments, joinedMs, fromMs = 0 }) {
  const missed = spokenOf(segments, { fromMs, upToMs: joinedMs })
  const words = missed.reduce((sum, segment) => sum + wordsOf(segment.text), 0)
  const ms = Number.isFinite(joinedMs) ? Math.max(0, joinedMs - fromMs) : 0
  return {
    worth: ms >= CATCHUP_MIN_MS && words >= CATCHUP_MIN_WORDS,
    segments: missed,
    words,
    ms
  }
}

export function transcriptOf(segments, nameOf, span = {}) {
  return spokenOf(segments, span).map((segment) => ({
    name: segment.name || nameOf(segment.key),
    startMs: segment.startMs,
    endMs: segment.endMs,
    text: segment.text
  }))
}

export function livePlan({
  now,
  lastAt = null,
  lastRunMs = 0,
  words,
  lastWords = 0,
  manual = false
}) {
  if (words === 0) return { due: false, waitMs: Infinity }
  if (lastAt === null) return { due: true, waitMs: 0 }
  const since = now - lastAt
  if (manual) {
    const wait = Math.max(0, LIVE_NOW_MS - since)
    return { due: wait === 0, waitMs: wait }
  }
  const every = Math.max(LIVE_EVERY_MS, lastRunMs * LIVE_BACKOFF)
  if (words - lastWords < LIVE_MIN_WORDS) return { due: false, waitMs: Infinity }
  const wait = Math.max(0, every - since)
  return { due: wait === 0, waitMs: wait }
}

export function totalWords(segments) {
  return spokenOf(segments).reduce((sum, segment) => sum + wordsOf(segment.text), 0)
}
