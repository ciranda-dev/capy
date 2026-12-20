export const MAX_POINTS = 5 // the worker's
export const MAX_POINT_TEXT = 500 // the worker's TEXT.noteBlock
export const MAX_CALL_MS = 6 * 60 * 60 * 1000 // the worker's
const CONTROL = /[\u0000-\u001f\u007f]/

export function typed(line, text, moment) {
  const first = (line.text ?? '').trim() === '' && text.trim() !== ''
  return { ...line, text, ms: first ? moment() : line.ms }
}

export function written(lines) {
  return (Array.isArray(lines) ? lines : []).filter(
    (line) => typeof line?.text === 'string' && line.text.trim() !== ''
  )
}

export function keyOf(lines) {
  let hash = 0x811c9dc5
  for (const line of written(lines)) {
    const part = line.ms + '\u0000' + line.text + '\u0001'
    for (let i = 0; i < part.length; i++) {
      hash ^= part.charCodeAt(i)
      hash = Math.imul(hash, 0x01000193) >>> 0
    }
  }
  return 'n' + written(lines).length + '-' + hash.toString(36)
}

export function current(lines, expanded) {
  return !!expanded && expanded.key === keyOf(lines)
}

export function pointsOf(expanded, id) {
  const note = (expanded?.notes || []).find((item) => item?.id === id)
  return Array.isArray(note?.points) ? note.points : []
}

export function pointCount(expanded) {
  return (expanded?.notes || []).reduce((sum, note) => sum + pointsOf(expanded, note.id).length, 0)
}

export function expandedOf(answer, lines, model) {
  const ids = new Set(written(lines).map((line) => line.id))
  const notes = (Array.isArray(answer) ? answer : [])
    .filter((note) => Array.isArray(note?.points) && ids.delete(note.id)) // each line once
    .map((note) => ({
      id: note.id,
      points: note.points
        .filter(
          (point) =>
            typeof point?.text === 'string' &&
            point.text.trim() !== '' &&
            point.text.length <= MAX_POINT_TEXT &&
            !CONTROL.test(point.text) &&
            Number.isInteger(point.ms) &&
            point.ms >= 0 &&
            point.ms <= MAX_CALL_MS
        )
        .slice(0, MAX_POINTS)
        .map((point) => ({ text: point.text, ms: point.ms }))
    }))
  return { model: String(model || 'AI').slice(0, 64), key: keyOf(lines), notes }
}

export function shareBlocks(lines, expanded, { withPoints = false, say, clock }) {
  const mine = written(lines)
  if (mine.length === 0) return []
  const points = withPoints ? pointCount(expanded) > 0 : false
  const blocks = [{ kind: 'heading', text: say.heading }]
  if (points) blocks.push({ kind: 'text', text: say.disclaimer })
  for (const line of mine) {
    blocks.push({ kind: 'bullet', text: line.text })
    if (!points) continue
    for (const point of pointsOf(expanded, line.id)) {
      blocks.push({ kind: 'text', text: say.point(point.text, clock(point.ms)) })
    }
  }
  return blocks
}
