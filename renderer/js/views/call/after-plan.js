export const STEPS = ['minutes', 'found', 'chapters', 'mynotes']
export const MIN_SPOKEN = 1
export const CATCH_UP_FOR = 2 * 24 * 60 * 60 * 1000
export const KEPT = 100

export function spokenOf(segments) {
  return (Array.isArray(segments) ? segments : []).filter(
    (segment) => typeof segment?.text === 'string' && segment.text.trim() !== ''
  ).length
}

export function worthPreparing(segments) {
  return spokenOf(segments) >= MIN_SPOKEN
}

export function stepsOf(wants = {}) {
  return STEPS.filter((step) => {
    if (step === 'minutes') return wants.minutes !== false
    if (step === 'found') return wants.findings !== false || wants.questions !== false
    if (step === 'mynotes') return wants.mynotes === true
    return true
  })
}

export function foundKinds(wants = {}) {
  return [
    ...(wants.findings !== false ? ['findings'] : []),
    ...(wants.questions !== false ? ['questions'] : [])
  ]
}

export const ROWS = ['minutes', 'findings', 'questions', 'chapters', 'mynotes']
export const ROW_STEP = {
  minutes: 'minutes',
  findings: 'found',
  questions: 'found',
  chapters: 'chapters',
  mynotes: 'mynotes'
}

export const STATES = ['waiting', 'running', 'done', 'failed', 'skipped', 'off', 'none']
const IDLE = ['done', 'off', 'none']

export function rowsFor(wants = {}) {
  return {
    minutes: { state: wants.minutes !== false ? 'waiting' : 'off' },
    findings: { state: wants.findings !== false ? 'waiting' : 'off' },
    questions: { state: wants.questions !== false ? 'waiting' : 'off' },
    chapters: { state: 'waiting' },
    mynotes: { state: wants.mynotes === true ? 'waiting' : 'none' }
  }
}

export function rowsAgain(rows, wants = {}, steps = null) {
  const fresh = rowsFor(wants)
  const out = {}
  for (const row of ROWS) {
    const was = rows?.[row]
    const again = steps === null ? was?.state !== 'done' : steps.includes(ROW_STEP[row])
    const switched = fresh[row].state === 'off' || was?.state === 'off'
    out[row] = !was || again || switched ? fresh[row] : was
  }
  return out
}

export function stepsLeft(rows, steps) {
  return steps.filter((step) =>
    ROWS.some((row) => ROW_STEP[row] === step && !IDLE.includes(rows?.[row]?.state || 'waiting'))
  )
}

export function shareOf(row) {
  if (row?.state !== 'running') return null
  const { done, total } = row
  if (!Number.isInteger(done) || !Number.isInteger(total) || total < 2) return null
  if (done < 0 || done > total) return null
  return done / total
}

export function settled(rows) {
  return !!rows && ROWS.every((row) => !['waiting', 'running'].includes(rows[row]?.state))
}

export function paused(rows) {
  const out = { ...rows }
  for (const row of ROWS) if (out[row]?.state === 'running') out[row] = { state: 'waiting' }
  return out
}

export function remember(list, id, max = KEPT) {
  const next = (Array.isArray(list) ? list : []).filter((one) => one !== id)
  next.push(id)
  return next.slice(-max)
}

export function missedOf(joined, done, calls, now) {
  const finished = new Set(Array.isArray(done) ? done : [])
  const out = []
  for (const entry of Array.isArray(joined) ? joined : []) {
    if (!entry || finished.has(entry.callId)) continue
    const call = (calls.get(entry.roomId) || []).find((one) => one.id === entry.callId)
    if (!call || !call.endedAt || !(call.segments >= MIN_SPOKEN)) continue
    if (now - call.endedAt > CATCH_UP_FOR) continue
    out.push({ roomId: entry.roomId, callId: entry.callId })
  }
  return out
}

export function minutesShown(mine, shared, me) {
  if (mine?.minutes) {
    return { minutes: { ...mine.minutes, by: me, at: mine.at, model: mine.model }, mine: true }
  }
  if (shared) return { minutes: shared, mine: shared.by === me }
  return null
}
