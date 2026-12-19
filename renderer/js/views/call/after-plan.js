// What this device prepares by itself once a call is over for it (js/after-call.js), the parts
// that need nothing else: whether a call has enough talk, which helpers run and in what order,
// which calls this device was in and never got its notes for, and whose minutes the notes show.
// An ES module with no imports, so test/after-plan.js reads and runs it as it is.

// The helpers, in the order they run, one after the other on the one model: your minutes, then
// the decisions, tasks and unanswered questions to add with a click, then the chapters
export const STEPS = ['minutes', 'found', 'chapters']
// Lines said that a call needs before anything is prepared: the same as the minutes (a call where
// nothing was transcribed has nothing to write from)
export const MIN_SPOKEN = 1
// A call this device was in and never got its notes for is prepared at the next start only if it
// ended this recently: an old one waits for a click
export const CATCH_UP_FOR = 2 * 24 * 60 * 60 * 1000
export const KEPT = 100 // calls a device remembers being in, and having prepared

export function spokenOf(segments) {
  return (Array.isArray(segments) ? segments : []).filter(
    (segment) => typeof segment?.text === 'string' && segment.text.trim() !== ''
  ).length
}

export function worthPreparing(segments) {
  return spokenOf(segments) >= MIN_SPOKEN
}

// Which helpers run for a call, in order. wants: { minutes, findings, questions } — the switches
// in Settings → Notes & AI. The chapters have no switch: they are only ever on this device
export function stepsOf(wants = {}) {
  return STEPS.filter((step) => {
    if (step === 'minutes') return wants.minutes !== false
    if (step === 'found') return wants.findings !== false || wants.questions !== false
    return true
  })
}

// The kinds the found step looks for: [] when both switches are off
export function foundKinds(wants = {}) {
  return [
    ...(wants.findings !== false ? ['findings'] : []),
    ...(wants.questions !== false ? ['questions'] : [])
  ]
}

// ---- 16g: what each helper is doing, a row each, as it truly runs

// The rows the notes show, in the order they run: the minutes, the decisions and tasks (one look
// finds both), the questions nobody answered, and the chapters. Each belongs to a step above
export const ROWS = ['minutes', 'findings', 'questions', 'chapters']
export const ROW_STEP = {
  minutes: 'minutes',
  findings: 'found',
  questions: 'found',
  chapters: 'chapters'
}

// A row is { state, done?, total?, count?, decisions?, tasks?, error? }. state: 'waiting' (its
// turn hasn't come), 'running', 'done', 'failed' (with the error), 'skipped' (it didn't run: the
// look before it in the same step failed) or 'off' (its switch is off in Settings)
export const STATES = ['waiting', 'running', 'done', 'failed', 'skipped', 'off']

// The rows of a call that is going to be prepared, for the switches as they are now
export function rowsFor(wants = {}) {
  return {
    minutes: { state: wants.minutes !== false ? 'waiting' : 'off' },
    findings: { state: wants.findings !== false ? 'waiting' : 'off' },
    questions: { state: wants.questions !== false ? 'waiting' : 'off' },
    chapters: { state: 'waiting' }
  }
}

// The rows again for a new run of some steps (all that aren't done when `steps` is null): those
// rows wait again; the others keep what they had (a step done in this run of the app isn't done
// twice); and a switch decides as it is now (turned off: off; turned on again: it waits)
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

// The steps that still have something to do: a row of theirs that isn't done or off
export function stepsLeft(rows, steps) {
  return steps.filter((step) =>
    ROWS.some(
      (row) => ROW_STEP[row] === step && !['done', 'off'].includes(rows?.[row]?.state || 'waiting')
    )
  )
}

// A row's bar: the share done, only while it runs and a count of more than one part says where
// it is; null when nothing measures it (the bar then claims no share)
export function shareOf(row) {
  if (row?.state !== 'running') return null
  const { done, total } = row
  if (!Number.isInteger(done) || !Number.isInteger(total) || total < 2) return null
  if (done < 0 || done > total) return null
  return done / total
}

// Whether every row has its outcome (none waits or runs)
export function settled(rows) {
  return !!rows && ROWS.every((row) => !['waiting', 'running'].includes(rows[row]?.state))
}

// What ran gave way (a call began, or something you asked for went first): it waits again
export function paused(rows) {
  const out = { ...rows }
  for (const row of ROWS) if (out[row]?.state === 'running') out[row] = { state: 'waiting' }
  return out
}

// The list with an id added at the end once, the oldest going past `max`
export function remember(list, id, max = KEPT) {
  const next = (Array.isArray(list) ? list : []).filter((one) => one !== id)
  next.push(id)
  return next.slice(-max)
}

// The calls to prepare now, at a start: ones this device was in (joined: [{ roomId, callId }]),
// that the room says are over with something said, that ended within CATCH_UP_FOR, and that
// were not prepared already (done: [callId]). calls: room id -> the room's call list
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

// The minutes the notes show: yours, written on this computer, first; else the ones the room has
// (another person's, or an older app's), with whose they are. mine: { minutes, model, at } | null;
// shared: the room's minutes ({ …, by, at, model }) | null; me: your key
export function minutesShown(mine, shared, me) {
  if (mine?.minutes) {
    return { minutes: { ...mine.minutes, by: me, at: mine.at, model: mine.model }, mine: true }
  }
  if (shared) return { minutes: shared, mine: shared.by === me }
  return null
}
