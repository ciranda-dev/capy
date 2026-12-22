const test = require('brittle')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')

function roomAudioWith(heard, toasts = []) {
  const source = fs
    .readFileSync(path.join(ROOT, 'renderer/js/media/room-audio.js'), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export /gm, '')
  const ai = {
    hearRoom: (space, callId, atMs, pcm) => {
      if (pcm === 'fail') throw new Error('no room')
      heard.push({ space, callId, atMs, pcm })
    }
  }
  const toWhisper = (frames) => Promise.resolve(frames[0].fail ? 'fail' : frames.length)
  const t = (text) => text
  const toast = (text) => toasts.push(text)
  return new Function('ai', 'toWhisper', 't', 'toast', source + '\nreturn createRoomAudio')(
    ai,
    toWhisper,
    t,
    toast
  )
}

test('should send the room audio in pieces laid at their moments in the call', async (t) => {
  const heard = []
  let now = 1000
  const room = roomAudioWith(heard)({ clock: () => now, space: 's', callId: 'c' })
  const frames = (count) => {
    for (let i = 0; i < count; i++) {
      now += 20
      room.frame(new Float32Array(960))
    }
  }
  frames(250)
  now += 400
  frames(10)
  room.pause()
  now += 3000
  frames(2)
  await room.stop()
  t.alike(
    heard.map(({ atMs, pcm }) => [atMs, pcm]),
    [
      [1000, 250],
      [6000, 10],
      [9600, 2]
    ],
    'five seconds a piece, each after the last however late its frames came, and after a pause where the clock says'
  )
  t.ok(heard.every((piece) => piece.space === 's' && piece.callId === 'c'))
  t.is(room.callId, 'c')
})

test('should keep sending after a piece is lost, and say so once', async (t) => {
  const heard = []
  const toasts = []
  let now = 0
  const room = roomAudioWith(heard, toasts)({ clock: () => now, space: 's', callId: 'c' })
  const send = (count, fail = false) => {
    for (let i = 0; i < count; i++) {
      now += 20
      room.frame(Object.assign(new Float32Array(960), { fail }))
    }
  }
  send(250, true)
  send(250, true)
  send(10)
  await room.stop()
  t.alike(
    heard.map((piece) => piece.pcm),
    [10],
    'the piece after the lost ones still goes'
  )
  t.is(toasts.length, 1, 'one warning for the call')
})
