// The window's side of the AI that follows a call, the parts that don't need a
// model or the page: who is worth a "Catch me up" and what they missed, the transcript as the AI
// worker reads it, and how often the "so far" is redone. Pure, so test/follow-plan.js can run it.

export const CATCHUP_MIN_MS = 90 * 1000 // a call this old when you join is one you joined late
export const CATCHUP_MIN_WORDS = 60 // …and with at least this much said before you came
export const LIVE_EVERY_MS = 3 * 60 * 1000 // "every few minutes"
export const LIVE_MIN_WORDS = 30 // new words said since the last one, below which nothing is redone
export const LIVE_BACKOFF = 8 // the model works at most 1 in 9 of the time: slow computers wait
export const LIVE_NOW_MS = 20 * 1000 // "Update now" twice in a row waits at least this long

// Scripts written without spaces between words (Chinese, Japanese, Thai, Lao, Khmer, Burmese):
// there a word is what Unicode's word breaks find, not what lies between spaces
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

// Whether someone who joined `joinedMs` into the call (ms on the call's own clock) has missed
// enough to be caught up, and what they missed: what was said since `fromMs` (0, or when they
// last left the same call) and before they came. { worth, segments, words, ms }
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

// The segments as the AI worker reads them: [{ name, startMs, endMs, text }], `nameOf(key)` the
// name people see. Only what was said in [fromMs, upToMs)
export function transcriptOf(segments, nameOf, span = {}) {
  return spokenOf(segments, span).map((segment) => ({
    name: nameOf(segment.key),
    startMs: segment.startMs,
    endMs: segment.endMs,
    text: segment.text
  }))
}

// Whether the "so far" is due. `words` is what the transcript holds now, `lastWords` what the
// last one was made from, `lastRunMs` how long the model took then. It waits LIVE_EVERY_MS, or
// LIVE_BACKOFF times the last run if that is more, and does nothing until LIVE_MIN_WORDS new
// words are there. `manual` (the person asked) skips the wait and the new words, not LIVE_NOW_MS.
// Returns { due, waitMs } (Infinity: not until there is something new)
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
