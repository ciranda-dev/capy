const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/views/call/stage-view.js (9, 9b): what each person chooses to look at on their own
// stage, read and evaluated here as test/shelf.js does, since the renderer's modules are ES modules
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'stage-view.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [
  'FIT',
  'emptyView',
  'zoomOf',
  'setZoom',
  'toggleBeside',
  'setExpanded',
  'keepOnly',
  'chose',
  'layoutOf',
  'stripUnder'
]
// eslint-disable-next-line no-new-func
const s = new Function(SOURCE + `\nreturn { ${NAMES.join(', ')} }`)()

const SCREEN = 'screen:bruno'
const DECK = 'deck:q4'
const ANA = 'person:ana'
const BRUNO = 'person:bruno'

test('a zoom is kept per shared thing, and the fit is no zoom', (t) => {
  let view = s.emptyView()
  t.alike(s.zoomOf(view, SCREEN), s.FIT)
  view = s.setZoom(view, SCREEN, { scale: 2.5, x: 40, y: -10, extra: 1 })
  t.alike(s.zoomOf(view, SCREEN), { scale: 2.5, x: 40, y: -10 })
  t.alike(s.zoomOf(view, DECK), s.FIT, 'the other one is still fitted')
  view = s.setZoom(view, SCREEN, { scale: 1, x: 0, y: 0 })
  t.alike(view.zoom, {}, 'back to fit: forgotten')
})

test('a choice stays when another share starts or stops (9b)', (t) => {
  // share a screen and present a PDF, zoom one, have the other start or stop
  let view = s.setZoom(s.emptyView(), SCREEN, { scale: 3, x: 0, y: 0 })
  t.ok(s.chose(view, { onStage: [SCREEN] }), 'a zoom on what is on the stage is a choice')
  t.absent(s.chose(view, { onStage: [DECK] }), 'a zoom on something off the stage is not')
  t.absent(s.chose(s.emptyView(), { onStage: [SCREEN] }), 'nothing chosen')
  t.ok(s.chose(s.emptyView(), { pinnedByYou: true }), 'a tile you pinned')
  t.ok(s.chose(s.toggleBeside(s.emptyView(), DECK)), 'two side by side')
  t.ok(s.chose(s.setExpanded(s.emptyView(), SCREEN)), 'one full screen')
  // the PDF stops: the zoom on the screen stays
  view = s.toggleBeside(view, DECK)
  const after = s.keepOnly(view, [SCREEN, ANA, BRUNO])
  t.alike(s.zoomOf(after, SCREEN), { scale: 3, x: 0, y: 0 }, 'the zoom stays')
  t.is(after.beside, null, 'what went takes only its own choice with it')
  // the screen stops: its zoom goes, so it starts at the fit next time
  t.alike(s.keepOnly(view, [DECK]).zoom, {})
  t.is(s.keepOnly(s.setExpanded(view, SCREEN), [DECK]).expanded, null)
  t.is(s.keepOnly(s.setExpanded(view, 'canvas'), []).expanded, 'canvas')
  t.is(s.toggleBeside(s.toggleBeside(view, SCREEN), SCREEN).beside, null, 'the same press undoes')
})

test('should lay the stage out from what was chosen', (t) => {
  const ids = [DECK, SCREEN, ANA, BRUNO]
  const shared = [DECK, SCREEN]
  const none = s.emptyView()
  t.alike(s.layoutOf(none, { ids, shared }), {
    main: null,
    beside: null,
    strip: ids,
    expanded: false
  })
  t.alike(s.layoutOf(none, { ids, shared, pinned: SCREEN }), {
    main: SCREEN,
    beside: null,
    strip: [DECK, ANA, BRUNO],
    expanded: false
  })
  // the PDF beside the pinned screen, the people in the strip
  const beside = s.toggleBeside(none, DECK)
  t.alike(s.layoutOf(beside, { ids, shared, pinned: SCREEN }), {
    main: SCREEN,
    beside: DECK,
    strip: [ANA, BRUNO],
    expanded: false
  })
  // beside the canvas
  t.alike(s.layoutOf(beside, { ids, shared, canvas: true }), {
    main: 'canvas',
    beside: DECK,
    strip: [SCREEN, ANA, BRUNO],
    expanded: false
  })
  t.is(s.layoutOf(beside, { ids, shared }).beside, null, 'nothing main: no beside, the grid')
  t.is(s.layoutOf(beside, { ids, shared, pinned: DECK }).beside, null, 'never beside itself')
  t.is(
    s.layoutOf(s.toggleBeside(none, ANA), { ids, shared, pinned: SCREEN }).beside,
    null,
    'only a shared thing goes beside'
  )
  // full screen: that one alone
  t.alike(s.layoutOf(s.setExpanded(beside, SCREEN), { ids, shared, pinned: SCREEN }), {
    main: SCREEN,
    beside: null,
    strip: [],
    expanded: true
  })
  t.alike(s.layoutOf(s.setExpanded(none, 'canvas'), { ids, shared, canvas: true }).main, 'canvas')
  t.is(
    s.layoutOf(s.setExpanded(none, 'canvas'), { ids, shared }).expanded,
    false,
    'the canvas closed: no full screen of it'
  )
  t.is(s.layoutOf(s.setExpanded(none, ANA), { ids, shared }).expanded, false, 'a person: no')
  t.is(s.layoutOf(none, { ids, shared, pinned: 'person:gone' }).main, null, 'a pin that went')
})

test('1.0.18: the strip goes under a shared screen only when that gives its picture more room', (t) => {
  const box = { width: 620, height: 560 }
  t.is(s.stripUnder(), false, 'nothing known: beside')
  t.is(s.stripUnder({ shape: { w: 0, h: 10 }, box }), false, 'no shape: beside')
  t.is(
    s.stripUnder({ shape: { w: 570, h: 1278 }, box }),
    false,
    "a phone's portrait screen: beside"
  )
  t.is(s.stripUnder({ shape: { w: 1278, h: 570 }, box }), true, 'the phone turned: under')
  t.is(
    s.stripUnder({ shape: { w: 1920, h: 1080 }, box: { width: 1040, height: 560 } }),
    false,
    'a 16:9 screen on a wide stage: beside (800 against 662)'
  )
  t.is(s.stripUnder({ shape: { w: 1920, h: 1080 }, box }), true, 'on a narrow one: under')
  const tiny = s.stripUnder({ shape: { w: 16, h: 9 }, box: { width: 100, height: 100 } })
  t.is(typeof tiny, 'boolean', 'a stage smaller than the strip gives an answer, never NaN')
})

test('1.0.18: the arrangement in use stays unless the other gives over a tenth more', (t) => {
  // 16:9 in a stage where beside and under give nearly the same width
  const shape = { w: 16, h: 9 }
  // beside: min(w - 240, h * 16/9); under: min(w, (h - 188) * 16/9)
  const close = { width: 900, height: 560 } // beside 660, under 661.3
  t.is(s.stripUnder({ shape, box: close, under: false }), false, 'beside stays beside')
  t.is(s.stripUnder({ shape, box: close, under: true }), true, 'under stays under')
  const far = { width: 600, height: 560 } // beside 360, under 600
  t.is(s.stripUnder({ shape, box: far, under: false }), true, 'far more room under: it moves')
  const back = { width: 1400, height: 560 } // beside 995.6, under 661.3
  t.is(
    s.stripUnder({ shape, box: back, under: true }),
    false,
    'far more room beside: it moves back'
  )
})
