const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'after-plan.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const names = [...SOURCE.matchAll(/^(?:async function|function|const) (\w+)/gm)].map((m) => m[1])
const plan = new Function(SOURCE + `\nreturn { ${names.join(', ')} }`)()

const ANA = 'a'.repeat(64)
const BRUNO = 'b'.repeat(64)
const MINUTES = { title: 'Beta', summary: 'Ship it.' }

test('should prepare a call only when something was said', (t) => {
  t.is(plan.spokenOf([{ text: 'hi' }, { text: '  ' }, { text: null }, null]), 1)
  t.is(plan.spokenOf(null), 0)
  t.ok(plan.worthPreparing([{ text: 'hi' }]))
  t.absent(plan.worthPreparing([{ text: '' }]), 'nothing transcribed: nothing to write from')
})

test('should run every helper, one after the other, unless its switch is off', (t) => {
  t.alike(plan.stepsOf(), ['minutes', 'found', 'chapters'])
  t.alike(plan.stepsOf({ minutes: false }), ['found', 'chapters'])
  t.alike(plan.stepsOf({ findings: false, questions: false }), ['minutes', 'chapters'])
  t.alike(plan.stepsOf({ findings: false }), ['minutes', 'found', 'chapters'])
  t.alike(plan.foundKinds(), ['findings', 'questions'])
  t.alike(plan.foundKinds({ questions: false }), ['findings'])
  t.alike(plan.foundKinds({ findings: false, questions: false }), [])
})

test('both leave at once: each device writes its own minutes, with no election', (t) => {
  const ana = plan.stepsOf({ minutes: true })
  const bruno = plan.stepsOf({ minutes: true })
  t.ok(ana.includes('minutes') && bruno.includes('minutes'))
  const mine = { minutes: MINUTES, model: 'QWEN', at: 5 }
  const shared = { ...MINUTES, title: 'Other', by: BRUNO, at: 4 }
  const shown = plan.minutesShown(mine, shared, ANA)
  t.is(shown.minutes.title, 'Beta')
  t.is(shown.minutes.by, ANA)
  t.is(shown.minutes.model, 'QWEN')
  t.ok(shown.mine)
})

test('one has no model: the room’s minutes show, with whose they are', (t) => {
  const shared = { ...MINUTES, by: BRUNO, at: 4 }
  const shown = plan.minutesShown(null, shared, ANA)
  t.is(shown.minutes.by, BRUNO, 'written on Bruno’s computer')
  t.absent(shown.mine)
  t.ok(plan.minutesShown(null, { ...shared, by: ANA }, ANA).mine, 'the room’s were yours')
  t.is(plan.minutesShown(null, null, ANA), null, 'nobody has any: the notes say so')
  t.is(plan.minutesShown({ minutes: null }, null, ANA), null)
})

test('should remember calls, the oldest going', (t) => {
  t.alike(plan.remember(['a', 'b'], 'a'), ['b', 'a'])
  t.alike(plan.remember(null, 'a'), ['a'])
  t.alike(plan.remember(['a', 'b', 'c'], 'd', 2), ['c', 'd'])
  t.is(plan.KEPT, 100)
})

test('should prepare at a start the calls this device was in and never got its notes for', (t) => {
  const now = Date.UTC(2026, 9, 22, 12)
  const calls = new Map([
    [
      'r1',
      [
        { id: 'c1', endedAt: now - 60000, segments: 12 },
        { id: 'c2', endedAt: now - 60000, segments: 0 },
        { id: 'c3', endedAt: null, segments: 5 },
        { id: 'c4', endedAt: now - 3 * 24 * 3600000, segments: 5 },
        { id: 'c5', endedAt: now - 1000, segments: 5 }
      ]
    ]
  ])
  const joined = [
    { roomId: 'r1', callId: 'c1' },
    { roomId: 'r1', callId: 'c2' },
    { roomId: 'r1', callId: 'c3' },
    { roomId: 'r1', callId: 'c4' },
    { roomId: 'r1', callId: 'c5' },
    { roomId: 'r2', callId: 'c6' },
    null
  ]
  t.alike(plan.missedOf(joined, ['c5'], calls, now), [{ roomId: 'r1', callId: 'c1' }])
  t.alike(plan.missedOf(null, null, calls, now), [])
})

test('should keep a row per helper, waiting, running, done or off by its switch', (t) => {
  t.alike(plan.ROWS, ['minutes', 'findings', 'questions', 'chapters', 'mynotes'])
  const rows = plan.rowsFor({ minutes: false })
  t.is(rows.minutes.state, 'off', 'a switch that is off says so')
  t.is(rows.findings.state, 'waiting')
  t.is(rows.chapters.state, 'waiting', 'the chapters have no switch')
  t.alike(plan.stepsLeft(rows, plan.stepsOf({ minutes: false })), ['found', 'chapters'])

  const ran = {
    minutes: { state: 'done' },
    findings: { state: 'done', decisions: 1, tasks: 2 },
    questions: { state: 'failed', error: 'no' },
    chapters: { state: 'skipped' }
  }
  t.alike(plan.stepsLeft(ran, plan.stepsOf()), ['found', 'chapters'])
  const again = plan.rowsAgain(ran, {})
  t.is(again.minutes.state, 'done', 'what is done stays done')
  t.is(again.findings.state, 'done')
  t.is(again.questions.state, 'waiting', 'what failed waits for its turn again')
  t.is(again.chapters.state, 'waiting')
  const one = plan.rowsAgain(ran, {}, ['minutes'])
  t.is(one.minutes.state, 'waiting')
  t.is(one.questions.state, 'failed', 'the others keep what they had')
  t.is(plan.rowsAgain(ran, { findings: false }, []).findings.state, 'off')
  t.is(plan.rowsAgain(rows, {}, []).minutes.state, 'waiting', 'turned on again: it waits')
  t.ok(plan.rowsAgain(null, {}, []).chapters.state === 'waiting', 'nothing before: all wait')

  t.absent(plan.settled(plan.rowsFor({})), 'waiting is not settled')
  t.ok(plan.settled(ran), 'every row has its outcome')
  t.absent(plan.settled(null))
  const going = { ...ran, chapters: { state: 'running', done: 1, total: 3 } }
  t.is(plan.paused(going).chapters.state, 'waiting', 'what ran waits again when it gives way')
  t.is(plan.paused(going).minutes.state, 'done')
})

test('should read your own notes last, and only for a call where you wrote some', (t) => {
  t.alike(plan.stepsOf({ mynotes: true }), ['minutes', 'found', 'chapters', 'mynotes'])
  t.alike(plan.stepsOf({ mynotes: false }), ['minutes', 'found', 'chapters'])
  t.is(plan.rowsFor({}).mynotes.state, 'none', 'no notes: nothing to do, and no row to show')
  t.is(plan.rowsFor({ mynotes: true }).mynotes.state, 'waiting')
  const queued = plan.rowsFor({})
  const now = plan.rowsAgain(queued, { mynotes: true }, ['mynotes'])
  t.is(now.mynotes.state, 'waiting', 'notes found when it runs: it waits its turn')
  t.alike(plan.stepsLeft(now, plan.stepsOf({ mynotes: true })), [
    'minutes',
    'found',
    'chapters',
    'mynotes'
  ])
  const done = { ...now, minutes: { state: 'done' }, mynotes: { state: 'done', count: 3 } }
  t.is(plan.rowsAgain(done, { mynotes: true }).mynotes.state, 'done', 'done stays done')
  t.is(plan.rowsAgain(done, {}, ['mynotes']).mynotes.state, 'none', 'read as they are: none to do')
  const failed = { ...done, mynotes: { state: 'failed', error: 'No answer' } }
  t.alike(
    plan.rowsAgain(failed, {}, ['minutes']).mynotes,
    failed.mynotes,
    'another step again: your notes keep their row and its Try again'
  )
  t.alike(plan.rowsAgain(failed, {}, []).mynotes, failed.mynotes, 'a run without them keeps it too')
  t.alike(plan.stepsLeft({ mynotes: { state: 'none' } }, ['mynotes']), [])
  const over = { minutes: done.minutes, findings: done.minutes, questions: done.minutes }
  t.ok(plan.settled({ ...over, chapters: { state: 'done' }, mynotes: { state: 'none' } }))
  t.is(plan.ROW_STEP.mynotes, 'mynotes')
  t.ok(plan.STATES.includes('none'))
})

test('should fill a bar only with what the worker counted', (t) => {
  t.is(plan.shareOf({ state: 'running', done: 2, total: 4 }), 0.5)
  t.is(plan.shareOf({ state: 'running', done: 0, total: 4 }), 0, 'counted before the first')
  t.is(plan.shareOf({ state: 'running' }), null, 'no count: no share is claimed')
  t.is(plan.shareOf({ state: 'running', done: 1, total: 1 }), null, 'one part: nothing to count')
  t.is(plan.shareOf({ state: 'running', done: 5, total: 4 }), null, 'a count that makes no sense')
  t.is(plan.shareOf({ state: 'running', done: 1.5, total: 4 }), null)
  t.is(plan.shareOf({ state: 'done', done: 4, total: 4 }), null, 'done: no bar')
  t.is(plan.shareOf(null), null)
})
