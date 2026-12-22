const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'ink-model.js')
const source = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const { createInk, applyInk, inkNow, inkPieces, nearPoint } = new Function(
  source + '\nreturn { createInk, applyInk, inkNow, inkPieces, nearPoint }'
)()

const SCREEN = 'a'.repeat(64)
const line = (id, points, extra = {}) => ({ screen: SCREEN, kind: 'line', id, points, ...extra })

test('should draw a line as its points come, and fade it a few seconds after it ends', (t) => {
  const state = createInk()
  applyInk(state, 'b', line('l1', [[0, 0]]), 0)
  applyInk(state, 'b', line('l1', [[0.5, 0.5]], { end: true }), 100)
  applyInk(state, 'b', line('l1', [[1, 1]]), 200)
  t.alike(inkNow(state, 200).lines, [
    {
      from: 'b',
      points: [
        [0, 0],
        [0.5, 0.5]
      ],
      opacity: 1
    }
  ])
  t.is(inkNow(state, 3100).lines[0].opacity, 1, 'whole for three seconds')
  t.is(inkNow(state, 3600).lines[0].opacity, 0.5, 'then fading')
  t.is(inkNow(state, 4100).lines.length, 0, 'gone after a second more')
  t.is(state.lines.size, 0, 'and forgotten')
})

test('should keep a pinned line until it is cleared, and fade a line that never ended', (t) => {
  const state = createInk()
  applyInk(state, 'b', line('kept', [[0, 0]], { end: true, pinned: true }), 0)
  applyInk(state, 'b', line('open', [[0, 0]]), 0)
  t.is(inkNow(state, 12000).lines.length, 2, 'the open line still shows')
  t.alike(
    inkNow(state, 13500).lines.map((l) => l.opacity),
    [1, 0.5],
    'an open line is taken as ended after ten seconds'
  )
  t.is(inkNow(state, 14000).lines.length, 1)
  t.is(inkNow(state, 60000).lines.length, 1, 'the pinned one stays')
  t.absent(inkNow(state, 60000).moving, 'nothing left to move')
})

test('should clear only your own lines, or every line when the sharer clears', (t) => {
  const state = createInk()
  applyInk(state, 'b', line('1', [[0, 0]], { pinned: true }), 0)
  applyInk(state, 'c', line('1', [[0, 0]], { pinned: true }), 0)
  applyInk(state, SCREEN, line('1', [[0, 0]], { pinned: true }), 0)
  t.is(state.lines.size, 3, 'lines of the same id from two people are apart')
  applyInk(state, 'b', { screen: SCREEN, kind: 'clear' }, 0)
  t.alike(
    [...state.lines.values()].map((l) => l.from),
    ['c', SCREEN]
  )
  applyInk(state, SCREEN, { screen: SCREEN, kind: 'clear' }, 0)
  t.is(state.lines.size, 0)
})

test('should show a laser as a short trail', (t) => {
  const state = createInk()
  applyInk(state, 'b', { screen: SCREEN, kind: 'laser', point: [0.1, 0.1] }, 0)
  applyInk(state, 'b', { screen: SCREEN, kind: 'laser', point: [0.2, 0.2] }, 1000)
  const now = inkNow(state, 1100)
  t.alike(
    now.lasers[0].trail.map((p) => p.point),
    [
      [0.1, 0.1],
      [0.2, 0.2]
    ]
  )
  t.ok(now.moving)
  t.alike(inkNow(state, 1300).lasers[0].trail.length, 1, 'the oldest point left the trail')
  t.is(inkNow(state, 2300).lasers.length, 0)
  t.is(state.lasers.size, 0)
})

test('should send a line in pieces the worker takes, and one even with no new point', (t) => {
  const points = Array.from({ length: 130 }, (_, i) => [i / 130, 0])
  t.alike(
    inkPieces(points).map((piece) => piece.length),
    [64, 64, 2]
  )
  t.alike(inkPieces(points).flat(), points)
  t.alike(inkPieces([]), [[]], 'an end still goes out')
})

test('should keep at most 200 lines a person, dropping their oldest', (t) => {
  const state = createInk()
  for (let i = 0; i < 201; i++) applyInk(state, 'b', line(String(i), [[0, 0]], { pinned: true }), 0)
  applyInk(state, 'c', line('x', [[0, 0]], { pinned: true }), 0)
  t.is(state.lines.size, 201)
  t.absent(state.lines.has('b/0'), 'the oldest of theirs went')
  t.ok(state.lines.has('c/x'), 'nobody else’s')
})

test('should keep points on the screen, to four places', (t) => {
  t.alike(nearPoint(0.123456, 1.2), [0.1235, 1])
  t.alike(nearPoint(-3, 0.5), [0, 0.5])
})
