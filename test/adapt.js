const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/media/adapt.js: how a call's media gives way when the link or the computer struggles.
// It is an ES module with no imports, so it is read and evaluated here, as test/follow-plan.js
// does. And the playback worklet's jitter buffer, run here on a fake audio thread

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'media', 'adapt.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const names = [...SOURCE.matchAll(/^(?:async function|function|const) (\w+)/gm)].map((m) => m[1])
// eslint-disable-next-line no-new-func
const adapt = new Function(SOURCE + `\nreturn { ${names.join(', ')} }`)()

test('createRate: starts low, climbs on a good link, backs off on a poor one', (t) => {
  const { createRate, RATE_STEP_MS, RATE_SET_MS } = adapt
  const rate = createRate({ start: 300, min: 150, max: 600 })
  t.is(rate.bitrate, 300, 'the start')
  let now = 0
  t.is(rate.update('good', now), null, 'the first second only starts the clock')
  now += RATE_STEP_MS - 1
  t.is(rate.update('good', now), null, 'not a step yet')
  now += 1
  t.is(rate.update('good', now), null, 'a step up, but the encoder is set again only now and then')
  now += RATE_STEP_MS
  t.is(rate.update('good', now), 390, 'two steps up, set at once')
  t.is(rate.bitrate, 390)
  now += RATE_STEP_MS
  t.is(rate.update(null, now), null, 'nothing known: it holds')
  now += RATE_STEP_MS
  t.is(rate.update('fair', now), null, 'so-so: it holds')

  now += RATE_STEP_MS
  t.is(rate.update('poor', now), 273, 'poor: down at once')
  rate.ask()
  rate.ask()
  now += RATE_STEP_MS
  t.is(rate.update('good', now), 191, 'keyframes asked for again and again: down too')
  for (let i = 0; i < 5; i++) {
    now += RATE_STEP_MS
    rate.update('poor', now)
  }
  t.is(rate.bitrate, 150, 'never under the floor')
  now += RATE_STEP_MS
  t.is(rate.update('poor', now), null, 'at the floor nothing changes')

  for (let i = 0; i < 40; i++) {
    now += RATE_SET_MS
    rate.update('good', now)
  }
  t.is(rate.bitrate, 600, 'never over the most')

  t.is(createRate({ start: 9000, min: 1, max: 10 }).bitrate, 10, 'a start out of range is clamped')
})

test('createRate.cap: a lower ceiling takes the bitrate down at once, a higher one lets it climb', (t) => {
  const { createRate, RATE_STEP_MS, RATE_SET_MS } = adapt
  const rate = createRate({ start: 600, min: 150, max: 600 })
  t.ok(rate.cap(300), 'a lower ceiling: the encoder is set again')
  t.is(rate.bitrate, 300, 'down to it at once')
  t.is(rate.update('good', 0), null)
  t.absent(rate.cap(400), 'a higher one: nothing to set now')
  t.ok(rate.cap(50))
  t.is(rate.bitrate, 150, 'never under the floor')
  rate.cap(600)
  let now = 2
  for (let i = 0; i < 20; i++) rate.update('good', (now += RATE_SET_MS))
  t.is(rate.bitrate, 600, 'a ceiling raised again: it climbs back on a good link')
  rate.cap(600)
  t.is(rate.update('good', now + RATE_STEP_MS), null, 'the same ceiling changes nothing')
})

test('shareFor: what a track sends each one shrinks as more take it (1.0.15)', (t) => {
  const { shareFor, CAMERA_SEND, SCREEN_SEND } = adapt
  const CAMERA = { bitrate: 600000, min: 150000, maxWidth: 1280, framerate: 24 }
  const SCREEN = { bitrate: 2500000, min: 500000, maxWidth: 1920, framerate: 10 }
  t.alike(
    shareFor(1, CAMERA),
    { max: 600000, width: 1280, framerate: 24 },
    'one or a few: as before'
  )
  t.alike(shareFor(4, CAMERA), { max: 600000, width: 1280, framerate: 24 })
  t.alike(shareFor(6, CAMERA), { max: 400000, width: 960, framerate: 20 })
  t.alike(shareFor(8, CAMERA), { max: 300000, width: 960, framerate: 20 })
  t.alike(shareFor(12, CAMERA), { max: 200000, width: 640, framerate: 15 })
  t.alike(shareFor(40, CAMERA), { max: 150000, width: 480, framerate: 15 }, 'never under the floor')
  t.alike(shareFor(0, CAMERA), shareFor(1, CAMERA), 'nobody: as for one (nothing is encoded)')
  t.alike(shareFor('x', CAMERA), shareFor(1, CAMERA))
  t.ok(shareFor(8, CAMERA).max * 8 <= CAMERA_SEND, 'everyone together under what it sends at most')
  t.alike(shareFor(2, SCREEN, { screen: true }), { max: 2500000, width: 1920, framerate: 10 })
  t.alike(shareFor(8, SCREEN, { screen: true }), { max: 1000000, width: 1920, framerate: 10 })
  t.is(
    shareFor(30, SCREEN, { screen: true }).max,
    500000,
    'the screen keeps its size and its floor'
  )
  t.ok(shareFor(8, SCREEN, { screen: true }).max * 8 <= SCREEN_SEND)
})

// Frames of a camera at `fps` over `seconds`, each late by up to `jitter` ms (a fixed sequence),
// and which of them a pace at `wanted` lets through
function paced(fps, wanted, { seconds = 60, jitter = 0 } = {}) {
  const { createPace } = adapt
  let seed = 7
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  const times = []
  for (let n = 0; n < fps * seconds; n++) times.push((n * 1000) / fps + random() * jitter)
  times.sort((a, b) => a - b)
  const pace = createPace()
  return times.filter((at) => pace.take(at, typeof wanted === 'function' ? wanted(at) : wanted))
}

function gaps(taken) {
  let most = 0
  for (let i = 1; i < taken.length; i++) most = Math.max(most, taken[i] - taken[i - 1])
  return most
}

test('createPace: a camera at 30 sends 24 a second, evenly (1.0.18b)', (t) => {
  const taken = paced(30, 24)
  t.ok(Math.abs(taken.length / 60 - 24) < 0.1, taken.length / 60 + ' a second')
  t.ok(gaps(taken) <= 67, 'never two in a row left out: ' + Math.round(gaps(taken)) + ' ms')
  // older workers take 60 frames of a camera in a fixed 2 s window: never past 50
  let most = 0
  for (const start of taken) {
    most = Math.max(most, taken.filter((at) => at >= start && at < start + 2000).length)
  }
  t.ok(most <= 50, most + ' in the busiest 2 s')
})

test('createPace: a camera at the rate, with jitter, loses no frame', (t) => {
  t.is(paced(24, 24, { jitter: 10 }).length, 24 * 60, '24 at 24, each up to 10 ms late')
  t.is(paced(15, 24, { jitter: 10 }).length, 15 * 60, 'a slower camera: all of it')
  t.is(paced(10, 10, { jitter: 20 }).length, 10 * 60, 'a screen at 10')
})

test('createPace: a clock that goes back starts the grid again', (t) => {
  const pace = adapt.createPace()
  t.ok(pace.take(100000, 24))
  t.absent(pace.take(100010, 24), 'a frame 10 ms on waits for its slot')
  t.ok(pace.take(5000, 24), 'a new track whose clock starts lower goes on')
  t.ok(pace.take(5042, 24))
})

test('createPace: a faster camera, and a rate that changes in a big call', (t) => {
  t.ok(Math.abs(paced(60, 24).length / 60 - 24) < 0.1, 'a 60 fps camera: 24')
  const taken = paced(30, (at) => (at < 30000 ? 24 : 15))
  const first = taken.filter((at) => at < 30000).length / 30
  const second = taken.filter((at) => at >= 30000).length / 30
  t.ok(Math.abs(first - 24) < 0.2, '24 a second, then')
  t.ok(Math.abs(second - 15) < 0.2, '15 a second in a big call: ' + second)
})

test('keyDue: the first frame, every keyEvery, and an ask at most every KEY_GAP_MS', (t) => {
  const { keyDue, KEY_GAP_MS } = adapt
  const base = { wanted: false, sinceKey: 3, keyEvery: 72, lastKeyAt: 1000, now: 1500 }
  t.ok(keyDue({ ...base, lastKeyAt: null }), 'the first one')
  t.absent(keyDue(base))
  t.ok(keyDue({ ...base, sinceKey: 72 }), 'the periodic one')
  t.absent(keyDue({ ...base, wanted: true }), 'an ask right after a keyframe waits')
  t.ok(keyDue({ ...base, wanted: true, now: 1000 + KEY_GAP_MS }), 'and goes once the gap passed')
})

test('createStrain: a poor link or a late worker, for a while after', (t) => {
  const { createStrain, STRAIN_LAG, STRAIN_HOLD } = adapt
  const strain = createStrain()
  t.absent(strain.strained(0))
  strain.note({ level: 'good', lag: STRAIN_LAG }, 0)
  strain.note(undefined, 0)
  t.absent(strain.strained(0), 'a good second, and a lag at the line')
  strain.note({ level: 'fair', lag: STRAIN_LAG + 1 }, 100)
  t.ok(strain.strained(100), 'the worker late')
  t.ok(strain.strained(100 + STRAIN_HOLD - 1))
  t.absent(strain.strained(100 + STRAIN_HOLD), 'over after a while')
  strain.note({ level: 'poor' }, 200)
  t.ok(strain.strained(300), 'a poor link')
  strain.reset()
  t.absent(strain.strained(300), 'reset')
})

// The playback worklet, on a fake audio thread: 128 samples a quantum at 48 kHz
function worklet() {
  const file = path.join(__dirname, '..', 'renderer', 'js', 'media', 'worklets', 'playback.js')
  let Processor = null
  const scope = {
    AudioWorkletProcessor: class {
      constructor() {
        this.port = { onmessage: null }
      }
    },
    registerProcessor: (name, cls) => {
      Processor = cls
    }
  }
  // eslint-disable-next-line no-new-func
  new Function('globalThis', fs.readFileSync(file, 'utf8'))(scope)
  return new Processor()
}

const QUANTUM = 128
const FRAME = 960 // 20 ms

function play(node, quanta) {
  let silent = 0
  for (let i = 0; i < quanta; i++) {
    const out = new Float32Array(QUANTUM)
    node.process([], [[out]])
    if (out[QUANTUM - 1] === 0) silent++
  }
  return silent
}

function frames(node, count) {
  for (let i = 0; i < count; i++) node.port.onmessage({ data: new Float32Array(FRAME).fill(0.5) })
}

test('playback: a buffer that grows when the voice comes late, and eases back', (t) => {
  const node = worklet()
  const least = node.prebuffer
  t.is(least, 2880, '60 ms to start with')
  frames(node, 3)
  play(node, 30) // plays 60 ms, then runs dry
  t.is(node.playing, false, 'ran dry')
  frames(node, 3) // the voice again, soon: it was late
  play(node, 1)
  t.is(node.prebuffer, least + 960, '20 ms more')

  // A long silence (a mute) changes nothing
  play(node, 400)
  frames(node, 4)
  play(node, 1)
  t.is(node.prebuffer, least + 960, 'a mute is not lateness')

  // Ten seconds of steady voice: back down by 10 ms
  for (let i = 0; i < 3800; i++) {
    node.port.onmessage({ data: new Float32Array(QUANTUM).fill(0.5) })
    play(node, 1)
  }
  t.ok(node.prebuffer < least + 960, 'eased back')

  // A burst far past the buffer is trimmed
  frames(node, 40)
  t.ok(node.queued <= node.prebuffer + 140 * 48, 'trimmed')
})

test('playback: never more than 200 ms', (t) => {
  const node = worklet()
  for (let i = 0; i < 20; i++) {
    frames(node, 11)
    play(node, 200) // drains, runs dry
    frames(node, 11)
    play(node, 1)
  }
  t.is(node.prebuffer, 9600, '200 ms at most')
})
