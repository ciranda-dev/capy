const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/views/call/read-ahead-plan.js: which call is read ahead for a catch-up, and when
// again. ES modules, read and evaluated here as test/follow-plan.js does; the one import
// (follow-plan.js's word counts) is given the values that file has

const DIR = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call')
const evaluate = (file, given = '') => {
  const source = fs
    .readFileSync(path.join(DIR, file), 'utf8')
    .replace(/^import [^\n]*\n/gm, '')
    .replace(/^export /gm, '')
  const names = [...source.matchAll(/^(?:function|const) (\w+)/gm)].map((m) => m[1])
  return new Function(given + source + `\nreturn { ${names.join(', ')} }`)()
}
const follow = evaluate('follow-plan.js')
const plan = evaluate(
  'read-ahead-plan.js',
  `const CATCHUP_MIN_WORDS = ${follow.CATCHUP_MIN_WORDS}\nconst LIVE_MIN_WORDS = ${follow.LIVE_MIN_WORDS}\n`
)

const callId = '202611051200000-0a1b2c3d'
const ready = {
  lobby: 'room1',
  inCall: false,
  call: { callId, people: 2 },
  secure: false,
  on: true,
  model: true,
  light: true,
  wasIn: false
}

test('should read ahead the call whose lobby is open, and only then', (t) => {
  t.alike(plan.targetOf(ready), { roomId: 'room1', callId })
  t.is(
    plan.targetOf({ ...ready, lobby: null }),
    null,
    'no lobby open: a call on screen is not enough'
  )
  t.absent('shown' in ready, 'nothing reads the room on screen')
  t.is(plan.targetOf({ ...ready, inCall: true }), null, 'in a call: never beside another call')
  t.is(plan.targetOf({ ...ready, secure: true }), null, 'a secure room has no AI')
  t.is(plan.targetOf({ ...ready, on: false }), null, 'Catch me up turned off')
  t.is(plan.targetOf({ ...ready, model: false }), null, 'no model here: nothing downloads')
  t.is(plan.targetOf({ ...ready, light: false }), null, 'a model too heavy to write by itself')
  t.is(
    plan.targetOf({ ...ready, wasIn: true }),
    null,
    'a call you were in: a catch-up starts where you left'
  )
  t.is(plan.targetOf({ ...ready, call: null }), null, 'no call going on')
  t.is(plan.targetOf({ ...ready, call: { callId: '', people: 2 } }), null)
  t.is(plan.targetOf({ ...ready, call: { callId: 7, people: 2 } }), null)
  t.is(plan.targetOf({ ...ready, call: { callId, people: 0 } }), null, 'nobody in it')
  t.is(plan.targetOf({ ...ready, call: { callId, people: '2' } }), null)
})

test('should tell two targets apart', (t) => {
  const a = { roomId: 'r', callId }
  t.ok(plan.sameTarget(a, { ...a }))
  t.ok(plan.sameTarget(null, null))
  t.absent(plan.sameTarget(a, null))
  t.absent(plan.sameTarget(null, a))
  t.absent(plan.sameTarget(a, { ...a, callId: 'x' }))
  t.absent(plan.sameTarget(a, { ...a, roomId: 'q' }))
})

test('should read once enough was said, then again only as it grows', (t) => {
  const min = follow.CATCHUP_MIN_WORDS
  t.absent(plan.readDue({ words: min - 1, now: 0 }), 'too little for a catch-up')
  t.ok(plan.readDue({ words: min, now: 0 }), 'the first read')
  t.absent(plan.readDue({ words: NaN, now: 0 }))
  const last = { words: min, at: 1000 }
  const later = 1000 + plan.READ_EVERY_MS
  t.absent(plan.readDue({ words: min + follow.LIVE_MIN_WORDS, last, now: later - 1 }), 'too soon')
  t.absent(
    plan.readDue({ words: min + follow.LIVE_MIN_WORDS - 1, last, now: later }),
    'too little new'
  )
  t.ok(plan.readDue({ words: min + follow.LIVE_MIN_WORDS, last, now: later }))
  t.absent(
    plan.readDue({ words: 1e6, last: { words: Infinity, at: 0 }, now: 1e12 }),
    'a call too long to read ahead is not tried again'
  )
  t.is(plan.READ_EVERY_MS, 3 * 60 * 1000)
})
