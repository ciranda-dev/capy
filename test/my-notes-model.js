const test = require('brittle')
const fs = require('fs')
const path = require('path')
const rules = require('capy-worker/lib/rules')
const limits = require('capy-worker/lib/limits')
const ids = require('capy-worker/lib/rules-ids')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'my-notes-model.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [...SOURCE.matchAll(/^(?:function|const) (\w+)/gm)].map((match) => match[1])
// eslint-disable-next-line no-new-func
const m = new Function(SOURCE + `\nreturn { ${NAMES.join(', ')} }`)()

const MIN = 60000
const line = (id, text, ms) => ({ id, text, ms })

test('a line takes its moment when its first words are typed, and keeps it', (t) => {
  let now = 5 * MIN
  const moment = () => now
  const blank = line('b1', '', 1000)
  const first = m.typed(blank, 'p', moment)
  t.is(first.ms, 5 * MIN, 'the first words: now')
  now = 7 * MIN
  const more = m.typed(first, 'pricing', moment)
  t.is(more.ms, 5 * MIN, 'more words: the same moment')
  t.is(more.text, 'pricing')
  t.is(m.typed(more, '', moment).ms, 5 * MIN, 'emptied: it keeps it')
  t.is(m.typed(line('b2', '  ', 1000), '  x', moment).ms, 7 * MIN, 'spaces are no words')
  t.is(m.typed({ id: 'b3', ms: 1 }, 'x', moment).ms, 7 * MIN)
  t.is(m.typed(line('b4', 'kept', 1000), 'kept!', moment).ms, 1000)
})

test('the lines with words, and a key that says what the AI read', (t) => {
  const lines = [line('b1', 'pricing', 1000), line('b2', '  ', 2000), line('b3', 'hiring', 3000)]
  t.alike(
    m.written(lines).map((one) => one.id),
    ['b1', 'b3']
  )
  t.alike(m.written(null), [])
  t.alike(m.written([null, { text: 3 }]), [])
  const key = m.keyOf(lines)
  t.is(
    key,
    m.keyOf([line('b1', 'pricing', 1000), line('b3', 'hiring', 3000)]),
    'blank lines don’t count'
  )
  t.ok(/^[\w-]{1,64}$/.test(key), 'a key the worker keeps')
  t.not(key, m.keyOf([line('b1', 'pricing!', 1000), line('b3', 'hiring', 3000)]), 'other words')
  t.not(key, m.keyOf([line('b1', 'pricing', 1001), line('b3', 'hiring', 3000)]), 'another moment')
  t.not(key, m.keyOf([line('b3', 'hiring', 3000), line('b1', 'pricing', 1000)]), 'another order')
  t.is(m.keyOf([]), 'n0-' + (0x811c9dc5).toString(36))
  t.ok(m.current(lines, { key }))
  t.absent(m.current(lines, null))
  t.absent(m.current([line('b1', 'x', 0)], { key }))
})

test('the AI’s answer as it is kept: only your lines, only points with words and a moment', (t) => {
  const lines = [line('b1', 'pricing', 1000), line('b2', '', 0), line('b3', 'hiring', 3000)]
  const answer = [
    { id: 'b1', points: [{ text: 'Up 20%', ms: 61000, extra: 1 }, { text: 3, ms: 1 }, null] },
    { id: 'b2', points: [{ text: 'blank line', ms: 1 }] },
    { id: 'gone', points: [{ text: 'not a line of yours', ms: 1 }] },
    { id: 'b3', points: 'x' },
    null
  ]
  const kept = m.expandedOf(answer, lines, 'QWEN3_1_7B_INST_Q4')
  t.alike(kept, {
    model: 'QWEN3_1_7B_INST_Q4',
    key: m.keyOf(lines),
    notes: [{ id: 'b1', points: [{ text: 'Up 20%', ms: 61000 }] }]
  })
  t.is(m.expandedOf(null, lines, '').model, 'AI', 'a model with no name is still the AI')
  t.alike(m.expandedOf(null, lines, 'M').notes, [])
  t.alike(m.pointsOf(kept, 'b1'), [{ text: 'Up 20%', ms: 61000 }])
  t.alike(m.pointsOf(kept, 'b3'), [])
  t.alike(m.pointsOf(null, 'b1'), [])
  t.alike(m.pointsOf({ notes: [{ id: 'b1', points: 'x' }] }, 'b1'), [])
  t.is(m.pointCount(kept), 1)
  t.is(m.pointCount(null), 0)
})

test('the AI’s points as the worker keeps them: one line of words, a moment of the call, five a line', (t) => {
  const lines = [line('b1', 'pricing', 1000), line('b2', 'hiring', 2000)]
  const point = (text, ms = 1000) => ({ text, ms })
  const answer = [
    {
      id: 'b1',
      points: [
        point('kept'),
        point(''),
        point('   '),
        point('two\nlines'),
        point('a\ttab'),
        point('x'.repeat(m.MAX_POINT_TEXT + 1)),
        point('x'.repeat(m.MAX_POINT_TEXT)),
        point('before the call', -1),
        point('after the longest call', m.MAX_CALL_MS + 1),
        point('at the end', m.MAX_CALL_MS),
        point('half a millisecond', 1.5)
      ]
    },
    { id: 'b1', points: [point('the same line again')] },
    { id: 'b2', points: Array.from({ length: m.MAX_POINTS + 2 }, (_, i) => point('p' + i)) }
  ]
  const kept = m.expandedOf(answer, lines, 'M')
  t.alike(
    kept.notes.map((note) => note.id),
    ['b1', 'b2'],
    'each line once'
  )
  t.alike(
    m.pointsOf(kept, 'b1').map((one) => one.text),
    ['kept', 'x'.repeat(m.MAX_POINT_TEXT), 'at the end'],
    'only the points the worker takes'
  )
  t.alike(
    m.pointsOf(kept, 'b2').map((one) => one.text),
    ['p0', 'p1', 'p2', 'p3', 'p4']
  )
  t.is(m.MAX_POINTS, 5)
  t.is(m.MAX_POINT_TEXT, limits.TEXT.noteBlock.max)
  t.is(m.MAX_CALL_MS, ids.MAX_CALL_MS)
  t.ok(
    kept.notes.every((note) =>
      note.points.every((one) => limits.fits(one.text, limits.TEXT.noteBlock) && ids.isMs(one.ms))
    ),
    'every point fits the worker'
  )
})

test('what Share appends: a heading, your lines, and the AI’s points only when asked', (t) => {
  const lines = [line('b1', 'pricing', 1000), line('b2', '', 0), line('b3', 'hiring', 3000)]
  const expanded = {
    model: 'M',
    key: m.keyOf(lines),
    notes: [{ id: 'b1', points: [{ text: 'Up 20%', ms: 61000 }] }]
  }
  const say = {
    heading: 'Notes by Ana',
    disclaimer: 'Lines marked ✦ were added by an AI',
    point: (text, time) => '✦ ' + text + ' (' + time + ')'
  }
  const clock = (ms) => Math.floor(ms / MIN) + ':' + String((ms / 1000) % 60).padStart(2, '0')
  t.alike(m.shareBlocks(lines, expanded, { say, clock }), [
    { kind: 'heading', text: 'Notes by Ana' },
    { kind: 'bullet', text: 'pricing' },
    { kind: 'bullet', text: 'hiring' }
  ])
  const withPoints = m.shareBlocks(lines, expanded, { withPoints: true, say, clock })
  t.alike(withPoints, [
    { kind: 'heading', text: 'Notes by Ana' },
    { kind: 'text', text: 'Lines marked ✦ were added by an AI' },
    { kind: 'bullet', text: 'pricing' },
    { kind: 'text', text: '✦ Up 20% (1:01)' },
    { kind: 'bullet', text: 'hiring' }
  ])
  t.alike(
    m.shareBlocks(lines, null, { withPoints: true, say, clock }).map((block) => block.kind),
    ['heading', 'bullet', 'bullet'],
    'no points: no line about them'
  )
  t.alike(m.shareBlocks([line('b1', ' ', 0)], expanded, { say, clock }), [], 'nothing written')

  const ops = withPoints.map((block, i) => ({
    id: 'b' + i,
    kind: block.kind,
    text: block.text,
    pos: 'a' + i
  }))
  t.is(rules.noteOpsOf(ops).length, withPoints.length)
})
