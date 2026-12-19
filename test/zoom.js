const test = require('brittle')
const fs = require('fs')
const path = require('path')

// The maths of zooming the picture viewer (renderer/js/ui/zoom.js): an ES module with no imports,
// read and evaluated here as test/agenda.js does
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'ui', 'zoom.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [
  'FIT',
  'MIN',
  'STEP',
  'PAN',
  'isZoomed',
  'isFit',
  'maxScale',
  'clampPan',
  'zoomAt',
  'wheelFactor',
  'stepScale',
  'toggleScale',
  'panBy',
  'percent',
  'transform'
]
// eslint-disable-next-line no-new-func
const z = new Function(SOURCE + `\nreturn { ${NAMES.join(', ')} }`)()

const fit = { w: 800, h: 600 }
const frame = { w: 1000, h: 700 }
const natural = { w: 4000, h: 3000 }
const near = (a, b) => Math.abs(a - b) < 1e-6

test('fit is not zoomed, and the maximum follows the picture', (t) => {
  t.is(z.isZoomed(z.FIT), false)
  t.is(z.isZoomed({ scale: 1.0005, x: 0, y: 0 }), false)
  t.is(z.isZoomed({ scale: 1.2, x: 0, y: 0 }), true)
  t.is(z.maxScale(fit, { w: 1000, h: 750 }), 8)
  t.is(z.maxScale(fit, natural), 10) // twice the 5× that 100% is
  t.is(z.maxScale(fit, { w: 400000, h: 300000 }), 40)
  t.is(z.maxScale(fit, null), 8)
})

test('the picture never leaves its frame', (t) => {
  // 2×: 1600 × 1200 in 1000 × 700, so it can move 300 and 250 either way
  const far = z.clampPan({ scale: 2, x: 5000, y: -5000 }, fit, frame)
  t.alike(far, { scale: 2, x: 300, y: -250 })
  t.alike(z.clampPan({ scale: 2, x: 10, y: -20 }, fit, frame), { scale: 2, x: 10, y: -20 })
  // 1.1×: 880 wide fits in 1000, so it stays in the middle sideways, and not up and down
  const small = z.clampPan({ scale: 1.1, x: 90, y: 90 }, fit, frame)
  t.is(small.x, 0)
  t.is(small.y, 0) // 660 high in 700
  const tall = z.clampPan({ scale: 1.5, x: 0, y: 900 }, fit, frame)
  t.is(tall.y, 100) // 900 high in 700
})

test('zooming keeps the point under the pointer where it is', (t) => {
  const max = 8
  const at = { x: 200, y: -100 }
  const a = z.zoomAt(z.FIT, 2, at, fit, frame, max)
  t.is(a.scale, 2)
  // The picture's point under `at` before: u = at; after: pan + 2u = at
  t.ok(near(a.x + 2 * at.x, at.x) && near(a.y + 2 * at.y, at.y))
  // A second zoom from there keeps it too
  const b = z.zoomAt(a, 3, at, fit, frame, max)
  const u = { x: (at.x - a.x) / a.scale, y: (at.y - a.y) / a.scale }
  t.ok(near(b.x + 3 * u.x, at.x) && near(b.y + 3 * u.y, at.y))
  // Past the edge it stops at the frame's edge instead
  const edge = z.zoomAt(z.FIT, 2, { x: 480, y: 340 }, fit, frame, max)
  t.is(edge.x, -300)
  t.is(edge.y, -250)
})

test('zooming stops at fit on the way, and clamps to the floor and the maximum', (t) => {
  // from above, a zoom out that would cross fit stops there first
  t.alike(z.zoomAt({ scale: 3, x: 100, y: 50 }, 0.2, { x: 5, y: 5 }, fit, frame, 8), z.FIT)
  t.alike(z.zoomAt({ scale: 0.7, x: 0, y: 0 }, 1.4, { x: 5, y: 5 }, fit, frame, 8), z.FIT)
  t.is(z.zoomAt(z.FIT, 100, { x: 0, y: 0 }, fit, frame, 8).scale, 8)
  t.alike(z.zoomAt(z.FIT, 1, { x: 0, y: 0 }, fit, frame, 8), z.FIT)
})

test('from fit it zooms out a little further, centred, down to its floor (20.8)', (t) => {
  // the maintainer's case: the picture could never be made smaller than it opened
  const out = z.zoomAt(z.FIT, 0.8, { x: 300, y: -200 }, fit, frame, 8)
  t.alike(out, { scale: 0.8, x: 0, y: 0 }, 'smaller than its frame, it stays in the middle')
  t.is(z.zoomAt(out, 0.1, { x: 0, y: 0 }, fit, frame, 8).scale, z.MIN)
  t.is(z.MIN, 0.5)
  t.is(z.isZoomed(out), false, 'under fit is not zoomed in: no pan, the arrows change photo')
  t.is(z.isFit(out), false)
  t.is(z.isFit(z.FIT), true)
  t.is(z.isFit({ scale: 0.9995, x: 0, y: 0 }), true)
  t.is(z.percent(out, fit, natural), 16, 'the level says it')
})

test('the wheel, the pinch and the lines or pages of some systems', (t) => {
  t.ok(z.wheelFactor({ deltaY: -100 }) > 1, 'scrolling up zooms in')
  t.ok(z.wheelFactor({ deltaY: 100 }) < 1, 'and down zooms out')
  t.is(z.wheelFactor({ deltaY: 0 }), 1)
  t.ok(near(z.wheelFactor({ deltaY: -100 }) * z.wheelFactor({ deltaY: 100 }), 1))
  t.ok(
    z.wheelFactor({ deltaY: -5, ctrlKey: true }) > z.wheelFactor({ deltaY: -5 }),
    'a pinch is finer'
  )
  t.ok(near(z.wheelFactor({ deltaY: -3, deltaMode: 1 }), z.wheelFactor({ deltaY: -48 })))
  t.ok(near(z.wheelFactor({ deltaY: -1, deltaMode: 2 }), z.wheelFactor({ deltaY: -100 })))
  t.ok(
    near(z.wheelFactor({ deltaY: -9999 }), z.wheelFactor({ deltaY: -120 })),
    'one event goes only so far'
  )
})

test('+ and − step, stop at exactly fit on the way, and go under it to the floor', (t) => {
  t.is(z.stepScale(1, 1), z.STEP)
  t.ok(near(z.stepScale(2, -1), 2 / z.STEP))
  t.is(z.stepScale(1.2, -1), 1) // 0.96 would cross fit: it stops there
  t.is(z.stepScale(1.25, -1), 1)
  t.ok(near(z.stepScale(1, -1), 1 / z.STEP), 'from fit, − goes under it')
  t.is(z.stepScale(1 / z.STEP, 1), 1, 'and + comes back to exactly fit')
  t.is(z.stepScale(0.9, 1), 1)
  t.is(z.stepScale(0.6, -1), z.MIN)
  t.is(z.stepScale(z.MIN, -1), z.MIN)
})

test('a double click goes between fit and 100%', (t) => {
  const max = z.maxScale(fit, natural)
  t.is(z.toggleScale(z.FIT, fit, natural, max), 5) // 4000 px shown at 800
  t.is(z.toggleScale({ scale: 5, x: 0, y: 0 }, fit, natural, max), 1)
  t.is(z.toggleScale({ scale: 1.3, x: 0, y: 0 }, fit, natural, max), 1)
  t.is(z.toggleScale({ scale: 0.64, x: 0, y: 0 }, fit, natural, max), 1, 'under fit: back to fit')
  // A small picture drawn bigger than it is (a 256 px profile photo at 720) goes to twice the fit
  t.is(z.toggleScale(z.FIT, { w: 720, h: 720 }, { w: 256, h: 256 }, 8), 2)
  t.is(z.toggleScale(z.FIT, fit, null, 8), 2)
})

test("arrow keys pan the picture, on the screen's sides, within the frame", (t) => {
  const view = { scale: 2, x: 0, y: 0 }
  t.is(z.panBy(view, 'ArrowLeft', fit, frame).x, z.PAN)
  t.is(z.panBy(view, 'ArrowRight', fit, frame).x, -z.PAN)
  t.is(z.panBy(view, 'ArrowUp', fit, frame).y, z.PAN)
  t.is(z.panBy(view, 'ArrowDown', fit, frame).y, -z.PAN)
  t.is(z.panBy(view, 'a', fit, frame).x, 0)
  t.is(z.panBy({ scale: 2, x: 290, y: 0 }, 'ArrowLeft', fit, frame).x, 300)
})

test("the level is a share of the picture's own pixels", (t) => {
  t.is(z.percent(z.FIT, fit, natural), 20)
  t.is(z.percent({ scale: 5, x: 0, y: 0 }, fit, natural), 100)
  t.is(z.percent({ scale: 2, x: 0, y: 0 }, fit, null), 200)
})

test('the transform is a translate then a scale', (t) => {
  t.is(z.transform({ scale: 2.5, x: 10.126, y: -3 }), 'translate(10.13px, -3px) scale(2.5)')
})
