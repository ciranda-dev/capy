const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'room-voices.js')
const SOURCE = fs
  .readFileSync(FILE, 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '')
const names = [...SOURCE.matchAll(/^(?:function|const) (\w+)/gm)].map((m) => m[1])

function roomVoicesWith(values = {}, fits = true) {
  const settings = { get: (key) => values[key], set: (key, value) => (values[key] = value) }
  const ai = { roomFits: () => fits }
  const made = new Function('settings', 'ai', SOURCE + `\nreturn { ${names.join(', ')} }`)
  return { values, ...made(settings, ai) }
}

test('should keep the calls heard here, the last twenty, once each', (t) => {
  const v = roomVoicesWith()
  for (let i = 0; i < 25; i++) v.heard('room', 'call' + i)
  v.heard('room', 'call24')
  t.is(v.values.roomHeard.length, 20)
  t.ok(v.wasHeard('call24'))
  t.absent(v.wasHeard('call0'), 'the oldest went')
  v.forget('call24')
  t.absent(v.wasHeard('call24'))
})

test('should be on only where it was ticked, with transcription on and a model that fits', (t) => {
  const v = roomVoicesWith({ transcribe: true })
  t.absent(v.roomOn('a'))
  v.setRoomOn('a', true)
  t.ok(v.roomOn('a'))
  v.values.transcribe = false
  t.absent(v.roomOn('a'), 'nothing is recorded with transcription off')
  t.absent(roomVoicesWith({ transcribe: true, roomVoices: ['a'] }, false).roomOn('a'))
})

test('should forget a room: its calls, its names and its switch', (t) => {
  const v = roomVoicesWith({ transcribe: true })
  v.setRoomOn('a', true)
  v.heard('a', 'one')
  v.heard('b', 'two')
  v.keepNames('a', ['Ana'])
  v.keepNames('b', ['Bruno'])
  t.alike(v.forgetRoom('a'), ['one'], 'the calls whose audio goes')
  t.alike(v.values.roomHeard, [{ roomId: 'b', callId: 'two' }])
  t.alike(v.namesIn('a'), [])
  t.alike(v.namesIn('b'), ['Bruno'])
  t.absent(v.roomOn('a'))
})

test('should suggest the newest names first, each once, at most twelve', (t) => {
  const v = roomVoicesWith()
  v.keepNames('r', ['Ana', 'Bruno'])
  v.keepNames('r', ['Carla', 'Ana'])
  t.alike(v.namesIn('r'), ['Carla', 'Ana', 'Bruno'])
  v.keepNames(
    'r',
    Array.from({ length: 20 }, (_, i) => 'P' + i)
  )
  t.is(v.namesIn('r').length, 12)
  v.values.voiceNames.r.push(5)
  t.absent(v.namesIn('r').includes(5), 'only names')
})
