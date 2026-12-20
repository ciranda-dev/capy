const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'notes', 'comments-model.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [...SOURCE.matchAll(/^function (\w+)/gm)].map((match) => match[1])
// eslint-disable-next-line no-new-func
const m = new Function(SOURCE + `\nreturn { ${NAMES.join(', ')} }`)()

const MIN = 60000

test('a recording’s playhead is a moment of the call, and a moment a place in the recording', (t) => {
  t.is(m.momentAt(90000, 12.5), 102500, 'it started 1:30 into the call')
  t.is(m.momentAt(0, 0), 0)
  t.is(m.momentAt(90000, 1000, 10 * MIN), 10 * MIN, 'never past the call’s end')
  t.is(m.momentAt(NaN, Infinity), 0, 'a peer’s odd number reads as the start')
  t.is(m.secondsAt(90000, 102500), 12.5)
  t.is(m.secondsAt(90000, 1000), 0, 'a moment before it started plays from its start')
  t.is(m.secondsAt(undefined, 2000), 2)
  t.is(m.replayMoment(90000, 12.5, null), 102500, 'nothing picked: the playhead')
  t.is(m.replayMoment(90000, 0, 1000), 1000, 'picked before it began: the moment picked')
  t.is(m.replayMoment(90000, 10, 100000), 100000)
  t.is(m.replayMoment(90000, 30, 1000), 120000, 'played on since: the playhead')
  t.is(m.replayMoment(0, 3000, 50 * MIN, 20 * MIN), 20 * MIN, 'never past the call’s end')
  t.is(
    m.replayMoment(90000, 600, 15 * MIN, Infinity, 600),
    15 * MIN,
    'picked after the recording’s end: held at its end, still the moment picked'
  )
  t.is(
    m.replayMoment(90000, 600, 15 * MIN),
    690000,
    'played on, its length not known yet: the playhead'
  )
})

test('the call’s line spans the call, and puts a marker at each commented moment', (t) => {
  const notes = { startedAt: 1000, endedAt: 1000 + 20 * MIN }
  t.is(m.spanOf(notes), 20 * MIN)
  const going = { startedAt: 1000, endedAt: null, segments: [{ startMs: 0, endMs: 6 * MIN }] }
  t.is(m.spanOf(going, [{ momentMs: 5 * MIN }]), 6 * MIN, 'a call still going: what was said')
  const recording = { offsetMs: MIN, files: [{ duration: 600 }] }
  t.is(m.spanOf(going, [], recording), 11 * MIN, 'and what was recorded')
  t.is(
    m.spanOf(going, [], { offsetMs: MIN, files: [{}] }),
    6 * MIN,
    'a recording of no known length'
  )
  t.is(m.spanOf(null), 1, 'never zero')
  const comments = [
    { id: 'a', momentMs: 5 * MIN },
    { id: 'b', momentMs: MIN },
    { id: 'c', momentMs: 5 * MIN + 30000 },
    { id: 'd', momentMs: 30 * MIN },
    { id: 'e', momentMs: 6 * MIN }
  ]
  t.alike(m.markersOf(comments, 20 * MIN), [
    { momentMs: MIN, at: 0.05, count: 1, id: 'b' },
    { momentMs: 5 * MIN, at: 0.25, count: 2, id: 'a' },
    { momentMs: 6 * MIN, at: 0.3, count: 1, id: 'e' },
    { momentMs: 30 * MIN, at: 1, count: 1, id: 'd' }
  ])
  t.alike(m.markersOf([], 20 * MIN), [])
})

test('the replay plays the first recording with a file, and says what came since you looked', (t) => {
  t.is(m.recordingOf(null), null)
  t.is(m.recordingOf([{ id: 'x', files: [] }]), null)
  const one = { id: 'y', offsetMs: 0, files: [{ name: 'call.webm' }] }
  t.is(m.recordingOf([{ id: 'x' }, one, { id: 'z', files: [{}] }]), one)
  const seen = [{ seq: 0 }, { seq: 2 }]
  t.is(m.newSince(seen, undefined), 2, 'never looked: all are new')
  t.is(m.lastOf(seen), 2)
  t.is(m.lastOf([]), -1)
  t.is(m.newSince([{ seq: 0 }, { seq: 3 }], 2), 1, 'one deleted and one added: one new')
  t.is(m.newSince([{ seq: 0 }, { seq: 1 }, { seq: 2 }], 2), 0, 'someone unblocked: nothing new')
  t.is(m.hasNew(3, 2), true)
  t.is(m.hasNew(2, 2), false)
  t.is(m.hasNew(-1, undefined), false, 'no comments: nothing new')
  t.is(m.hasNew(0, undefined), true)
})
