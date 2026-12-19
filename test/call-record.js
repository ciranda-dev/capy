const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/views/call/record-model.js (CAPY 3): recording a call's pure parts, evaluated here as
// test/stage-view.js does, since the renderer's modules are ES modules
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'record-model.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [
  'MIMES',
  'RULES',
  'pickMime',
  'layoutTiles',
  'recordingNote',
  'ruleOf',
  'ruleOptions',
  'refusal',
  'refused'
]
// eslint-disable-next-line no-new-func
const r = new Function(SOURCE + `\nreturn { ${NAMES.join(', ')} }`)()

// English as the key, its {placeholders} filled
const say = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (all, name) => vars[name] ?? all)

test('the recording takes VP9, then VP8, then sound alone, and nothing else', (t) => {
  t.is(
    r.pickMime(() => true),
    'video/webm;codecs=vp9,opus'
  )
  t.is(
    r.pickMime((mime) => !mime.includes('vp9')),
    'video/webm;codecs=vp8,opus'
  )
  t.is(
    r.pickMime((mime) => mime.startsWith('audio/')),
    'audio/webm;codecs=opus'
  )
  t.is(
    r.pickMime((mime) => mime === 'video/mp4'),
    null
  )
})

test('tiles without a shared screen go in a grid that fills the frame', (t) => {
  t.alike(r.layoutTiles([], 1280, 720), [])
  t.alike(r.layoutTiles([{}], 1280, 720), [{ x: 0, y: 0, w: 1280, h: 720 }])
  const four = r.layoutTiles([{}, {}, {}, {}], 1280, 720)
  t.alike(
    four.map((box) => [box.x, box.y]),
    [
      [0, 0],
      [644, 0],
      [0, 364],
      [644, 364]
    ]
  )
  t.ok(four.every((box) => box.w === 636 && box.h === 356))
  const five = r.layoutTiles([{}, {}, {}, {}, {}], 1280, 720)
  t.is(new Set(five.map((box) => box.y)).size, 2, 'five in two rows of three')
})

test('a shared screen takes the frame, the people in a column beside it', (t) => {
  const boxes = r.layoutTiles([{}, { main: true }, {}], 1280, 720)
  t.alike(boxes[1], { x: 0, y: 0, w: 952, h: 720 })
  t.is(boxes[0].x, 960)
  t.is(boxes[2].x, 960)
  t.is(boxes[0].w, 320)
  t.ok(boxes[0].y < boxes[2].y, 'in their order')
  t.alike(r.layoutTiles([{ main: true }], 1280, 720), [{ x: 0, y: 0, w: 1280, h: 720 }])
})

test('the banner names who records, you as You, and nobody while nobody does', (t) => {
  const ana = { name: 'Ana', recording: true }
  const bo = { name: 'Bo', recording: true }
  const me = { me: true, recording: true }
  t.is(r.recordingNote([], say), '')
  t.is(r.recordingNote([{ name: 'Ana' }, { me: true }], say), '')
  t.is(r.recordingNote([me, { name: 'Ana' }], say), 'You’re recording')
  t.is(r.recordingNote([ana, { me: true }], say), 'Ana is recording')
  t.is(r.recordingNote([ana, bo], say), 'Ana, Bo are recording')
  t.is(r.recordingNote([ana, me], say), 'You and Ana are recording')
})

test('the rule: three choices, Everyone when the worker says nothing it knows', (t) => {
  t.alike(
    r.ruleOptions(say).map((option) => option.value),
    r.RULES
  )
  t.alike(
    r.ruleOptions(say).map((option) => option.label),
    ['Everyone', 'Owner and admins', 'Only the owner']
  )
  t.alike(r.ruleOf({ who: 'owner', mayRecord: true, mayChange: false }), {
    who: 'owner',
    mayRecord: true,
    mayChange: false
  })
  t.alike(r.ruleOf({ who: 'nobody', mayRecord: 'yes' }), {
    who: 'everyone',
    mayRecord: false,
    mayChange: false
  })
  t.alike(r.ruleOf(null), { who: 'everyone', mayRecord: false, mayChange: false })
  t.is(r.refusal('owner', say), 'Only the room’s owner can record its calls')
  t.is(r.refusal('admins', say), 'Only the room’s owner and admins can record its calls')
})

test('a refusal resets the recording whose start or end it answers, and no other', (t) => {
  const room = 'r1'
  const starting = { roomId: room, state: 'starting' }
  const stopping = { roomId: room, id: 'x', state: 'stopping' }
  const on = { roomId: room, id: 'x', state: 'on' }
  t.is(r.refused(starting, { request: 'recording-start', roomId: room }), 'start')
  t.is(r.refused(stopping, { request: 'recording-end', roomId: room }), 'end', 'deleted meanwhile')
  t.is(r.refused(on, { request: 'recording-start', roomId: room }), null, 'already started')
  t.is(
    r.refused(on, { request: 'recording-end', roomId: room }),
    'end',
    'the recorder stopped itself'
  )
  t.is(r.refused(starting, { request: 'recording-end', roomId: room }), null, 'not started yet')
  const calledOff = { roomId: room, id: 'x', state: 'stopping', cancelled: true }
  t.is(r.refused(calledOff, { request: 'recording-discard', roomId: room }), 'end')
  t.is(
    r.refused(stopping, { request: 'recording-discard', roomId: room }),
    null,
    'the dialog’s own'
  )
  t.is(r.refused(stopping, { request: 'recording-end', roomId: 'r2' }), null, 'another room')
  t.is(r.refused(stopping, { request: 'recording-save', roomId: room }), null, 'the dialog’s own')
  t.is(r.refused(null, { request: 'recording-end', roomId: room }), null, 'nothing recording')
})
