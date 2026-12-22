const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'record-model.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [
  'MIMES',
  'RULES',
  'pickMime',
  'takeMime',
  'isTake',
  'layoutTiles',
  'recordingNote',
  'studioNote',
  'voicesNote',
  'callNote',
  'ruleOf',
  'ruleOptions',
  'refusal',
  'refused'
]
// eslint-disable-next-line no-new-func
const r = new Function(SOURCE + `\nreturn { ${NAMES.join(', ')} }`)()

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

test('a studio take: camera and voice, voice alone, or a screen without sound', (t) => {
  const all = () => true
  t.is(r.takeMime(all, { video: true, audio: true }), 'video/webm;codecs=vp9,opus')
  t.is(r.takeMime(all, { video: false, audio: true }), 'audio/webm;codecs=opus')
  t.is(r.takeMime(all, { video: true, audio: false }), 'video/webm;codecs=vp9')
  t.is(
    r.takeMime((mime) => !mime.includes('vp9'), { video: true, audio: false }),
    'video/webm;codecs=vp8'
  )
  t.is(r.takeMime(all, { video: false, audio: false }), null)
  t.is(
    r.takeMime((mime) => mime.startsWith('audio/'), { video: true, audio: true }),
    null
  )
  t.ok(r.isTake({ source: 'camera' }))
  t.ok(r.isTake({ source: 'screen' }))
  t.absent(r.isTake({ source: 'call' }))
  t.absent(r.isTake({}))
  t.absent(r.isTake(null))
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
  t.is(r.recordingNote([ana, bo], say), 'Ana and Bo are recording')
  t.is(r.recordingNote([ana, me], say), 'You and Ana are recording')
  t.is(r.recordingNote([ana, bo, me], say), 'You, Ana and Bo are recording', 'you first, one list')
  const pt = (text, vars) =>
    say({ You: 'Você', '{names} are recording': '{names} estão gravando' }[text] || text, vars)
  t.is(r.recordingNote([ana, me], pt, 'pt-BR'), 'Você e Ana estão gravando', 'in its language')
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
  const end = { request: 'recording-end', roomId: room, id: 'x' }
  t.is(r.refused(starting, { request: 'recording-start', roomId: room }), 'start')
  t.is(r.refused(stopping, end), 'end', 'deleted meanwhile')
  t.is(r.refused(on, { request: 'recording-start', roomId: room }), null, 'already started')
  t.is(r.refused(on, end), 'end', 'the recorder stopped itself')
  t.is(r.refused(starting, end), null, 'not started yet')
  const calledOff = { roomId: room, id: 'x', state: 'stopping', cancelled: true }
  t.is(r.refused(calledOff, { ...end, request: 'recording-discard' }), 'end')
  t.is(r.refused(stopping, { ...end, request: 'recording-discard' }), null, 'the dialog’s own')
  t.is(r.refused(stopping, { ...end, roomId: 'r2' }), null, 'another room')
  t.is(r.refused(stopping, { ...end, request: 'recording-save' }), null, 'the dialog’s own')
  t.is(r.refused(null, end), null, 'nothing recording')
  const take = { request: 'recording-start', roomId: room, source: 'camera' }
  t.is(r.refused(starting, take), null, 'a studio take’s start')
  t.is(r.refused(starting, { ...take, source: 'call' }), 'start')
  t.is(r.refused(on, { ...end, id: 'y' }), null, 'a studio take’s end')
})

test('the studio line names its hosts, and the banner the others who record after them', (t) => {
  const ana = { name: 'Ana', recording: true, studio: true }
  const bo = { name: 'Bo', recording: true }
  const cy = { name: 'Cy', recording: true, studio: true }
  const me = { me: true, recording: true }
  t.is(r.studioNote([bo, me], say), '')
  t.is(r.studioNote([{ ...me, studio: true }, bo], say), 'You’re recording in studio mode')
  t.is(r.studioNote([ana, bo], say), 'Ana is recording in studio mode')
  t.is(r.studioNote([ana, cy], say), 'Ana and Cy are recording in studio mode')
  t.is(
    r.studioNote([ana, { ...me, studio: true }], say),
    'You and Ana are recording in studio mode'
  )
  t.is(r.callNote([], say), '')
  t.is(r.callNote([bo, me], say), 'You and Bo are recording')
  t.is(r.callNote([ana], say), 'Ana is recording in studio mode')
  t.is(r.callNote([ana, bo, me], say), 'Ana is recording in studio mode · You and Bo are recording')
  t.is(
    r.callNote([{ ...me, studio: true }, bo], say),
    'You’re recording in studio mode · Bo is recording'
  )
})

test('everyone in the call sees whose computer tells apart the voices of the people at it', (t) => {
  const ana = { name: 'Ana', voices: true }
  const bo = { name: 'Bo', voices: true }
  const me = { me: true, voices: true }
  t.is(r.voicesNote([{ name: 'Ana' }, { me: true }], say), '')
  t.is(
    r.voicesNote([ana], say),
    'Ana’s computer is telling apart the voices of the people with them'
  )
  t.is(
    r.voicesNote([ana, bo], say),
    'The computers of Ana and Bo are telling apart the voices of the people with them'
  )
  t.is(r.voicesNote([me], say), 'This computer is telling apart the voices of the people with you')
  t.is(
    r.callNote([{ name: 'Bo', recording: true }, ana], say),
    'Bo is recording · Ana’s computer is telling apart the voices of the people with them'
  )
})
