// a marker is 16px wide: on the narrowest line, 4% of it
const NEAR = 0.04

export function momentAt(offsetMs, seconds, spanMs = Infinity) {
  const ms = Math.round(numberOf(offsetMs) + numberOf(seconds) * 1000)
  return Math.max(0, Math.min(ms, spanMs))
}

export function secondsAt(offsetMs, momentMs) {
  return Math.max(0, (numberOf(momentMs) - numberOf(offsetMs)) / 1000)
}

export function replayMoment(offsetMs, seconds, picked, spanMs = Infinity, length = NaN) {
  const playhead = momentAt(offsetMs, seconds, spanMs)
  if (!Number.isFinite(picked)) return playhead
  const target = secondsAt(offsetMs, picked)
  // the browser holds the playhead at the recording's end
  const cued = target > length ? length : target
  const still = Math.abs(cued - numberOf(seconds)) < 0.25
  return still ? Math.max(0, Math.min(picked, spanMs)) : playhead
}

export function spanOf(notes, comments = [], recording = null) {
  const ended =
    notes && Number.isFinite(notes.endedAt) && Number.isFinite(notes.startedAt)
      ? notes.endedAt - notes.startedAt
      : 0
  const recorded = recording
    ? numberOf(recording.offsetMs) + numberOf(recording.files[0].duration) * 1000
    : 0
  return Math.max(
    1,
    ended,
    recorded,
    ...(notes?.segments || []).map((segment) => numberOf(segment.endMs)),
    ...comments.map((comment) => numberOf(comment.momentMs))
  )
}

export function markersOf(comments, spanMs) {
  const markers = []
  const byMoment = [...comments].sort((a, b) => numberOf(a.momentMs) - numberOf(b.momentMs))
  for (const comment of byMoment) {
    const ms = numberOf(comment.momentMs)
    const last = markers.at(-1)
    if (last && ms - last.momentMs < spanMs * NEAR) last.count++
    else markers.push({ momentMs: ms, at: Math.min(1, ms / spanMs), count: 1, id: comment.id })
  }
  return markers
}

export function recordingOf(recordings) {
  if (!Array.isArray(recordings)) return null
  return recordings.find((item) => Array.isArray(item?.files) && item.files.length > 0) || null
}

export function newSince(comments, seen) {
  return comments.filter((comment) => comment.seq > seenOf(seen)).length
}

export function hasNew(newest, seen) {
  return newest > seenOf(seen)
}

export function lastOf(comments) {
  return Math.max(-1, ...comments.map((comment) => comment.seq))
}

function seenOf(seen) {
  return Number.isInteger(seen) ? seen : -1
}

function numberOf(value) {
  return Number.isFinite(value) ? value : 0
}
