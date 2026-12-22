const test = require('brittle')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..', 'renderer', 'js')

function load(file, scope, names) {
  let source = fs.readFileSync(path.join(ROOT, file), 'utf8')
  source = source
    .replace(/^import[\s\S]*?from\s+'[^']+'\s*$/gm, '')
    .replace(/^export \{[^}]*\}.*$/gm, '')
    .replace(/^export /gm, '')
    .replace("new URL('./worklets/' + name, import.meta.url)", "'worklets/' + name")
  const keys = Object.keys(scope)
  return new Function(...keys, source + '\nreturn { ' + names.join(', ') + ' }')(
    ...keys.map((key) => scope[key])
  )
}

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))

const GUARD = ['decodable', 'MAX_SIDE', 'MAX_VIDEO_QUEUE', 'MAX_AUDIO_QUEUE']
const ADAPT = ['createPace', 'createRate', 'keyDue']
function mediaImports() {
  return { ...load('media/guard.js', {}, GUARD), ...load('media/adapt.js', {}, ADAPT) }
}

function fakeClock() {
  const clock = { now: 1e6 }
  clock.performance = { now: () => clock.now }
  clock.Date = class extends Date {
    static now() {
      return clock.now
    }
  }
  return clock
}

function vp8Key() {
  return new Uint8Array([0x10, 0, 0, 0x9d, 0x01, 0x2a, 0x80, 0x02, 0x68, 0x01])
}

function vp8Delta() {
  return new Uint8Array([0x11, 0, 0, 0, 0, 0, 0, 0, 0, 0])
}

function spy() {
  const fn = (...args) => {
    fn.calls.push(args)
  }
  fn.calls = []
  return fn
}

test('report says an error once per kind, and the helpers carry on', async (t) => {
  const seen = []
  const before = globalThis.reportError
  globalThis.reportError = (err) => seen.push(err)
  try {
    const safe = load('safe.js', {}, ['report', 'attempt', 'safely', 'settle', 'within'])
    const boom = () => {
      throw new Error('boom')
    }
    t.is(safe.attempt(boom, 'fallback'), 'fallback', 'a throw gives the fallback')
    t.is(safe.attempt(boom, 'again'), 'again')
    t.is(seen.length, 1, 'the same error is reported once, not every time')
    safe.attempt(() => {
      throw new TypeError('other')
    })
    t.is(seen.length, 2, 'another kind is reported')
    t.is(
      safe.attempt(() => 7, 0),
      7,
      'no throw: the value'
    )

    const wrapped = safe.safely(boom)
    t.is(wrapped(), undefined, 'a wrapped listener does not throw')
    const late = safe.safely(() => Promise.reject(new Error('late')))
    await late()
    await tick()
    t.is(seen.length, 3, 'a rejection is reported too')

    t.is(await safe.settle(Promise.reject(new Error('x')), 'ok'), 'ok', 'settle never rejects')
    await t.exception(safe.within(new Promise(() => {}), 20, 'timed out'), /timed out/)
    t.is(await safe.within(Promise.resolve(3), 20), 3, 'an answer in time passes through')
  } finally {
    globalThis.reportError = before
  }
})

test('the mic meter keeps going when its listener throws, and stops when asked', async (t) => {
  const frames = []
  const raf = (fn) => frames.push(fn)
  const track = { addEventListener() {}, stop() {} }
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] }
  class Context {
    createAnalyser() {
      return { fftSize: 0, getFloatTimeDomainData() {} }
    }
    createMediaStreamSource() {
      return { connect() {} }
    }
    close() {
      return Promise.resolve()
    }
  }
  const reported = spy()
  const { startMic } = load(
    'media/mic.js',
    {
      window: { AudioContext: Context },
      document: { hidden: false },
      navigator: { mediaDevices: { getUserMedia: () => Promise.resolve(stream) } },
      requestAnimationFrame: raf,
      cancelAnimationFrame() {},
      openMicStream: () => Promise.resolve(stream),
      report: reported
    },
    ['startMic']
  )
  let calls = 0
  let handle = null
  let stopAt = -1
  handle = await startMic(() => {
    calls++
    if (calls === stopAt) handle.stop()
    throw new Error('listener broke')
  })
  t.is(calls, 1, 'the first read called the listener (which threw)')
  for (let i = 0; i < 3; i++) frames.shift()()
  t.is(calls, 4, 'the loop went on after the throw, frame after frame')
  t.ok(frames.length > 0, 'and the next frame is asked for')

  stopAt = 5
  frames.shift()()
  t.is(calls, 6, 'stop() calls the listener once more with 0')
  t.is(frames.length, 0, 'a mic stopped from inside its own frame asks for no more')
})

class FakeDecoder {
  constructor(init) {
    this.init = init
    this.state = 'unconfigured'
    this.decoded = []
    this.constructor.all.push(this)
  }

  configure() {
    this.state = 'configured'
  }

  decode(chunk) {
    if (this.state !== 'configured') throw new Error('InvalidStateError')
    if (this.throws) throw new Error('refused')
    this.decoded.push(chunk)
  }

  close() {
    this.state = 'closed'
  }

  fail(err = new Error('decode failed')) {
    this.state = 'closed'
    this.init.error(err)
  }
}

function cameraModule(extra = {}) {
  FakeDecoder.all = []
  const reported = spy()
  const canvases = []
  const clock = fakeClock()
  const scope = {
    ...mediaImports(),
    performance: clock.performance,
    window: {
      VideoDecoder: FakeDecoder,
      EncodedVideoChunk: class {
        constructor(init) {
          Object.assign(this, init)
        }
      },
      ...extra
    },
    document: {
      createElement: () => {
        const canvas = { getContext: () => ({ drawImage() {} }) }
        canvases.push(canvas)
        return canvas
      }
    },
    openCameraStream: () => Promise.resolve(null),
    report: reported
  }
  return { reported, canvases, scope, clock }
}

test('a camera decoder that errors is rebuilt on the same canvas, from the next keyframe', (t) => {
  const { reported, scope, clock } = cameraModule()
  const { createVideoPlayer } = load('media/camera.js', scope, ['createVideoPlayer'])
  const asked = []
  const player = createVideoPlayer((from) => asked.push(from))
  const key = vp8Key()
  const delta = vp8Delta()

  player.push('ana', 1, true, key)
  const canvas = player.canvasFor('ana')
  t.is(FakeDecoder.all.length, 1)
  t.is(FakeDecoder.all[0].decoded.length, 1, 'the first keyframe is decoded')

  FakeDecoder.all[0].fail()
  t.is(FakeDecoder.all.length, 2, 'the closed decoder is replaced at once')
  t.alike(asked, ['ana'], 'and a keyframe is asked for')
  t.is(player.canvasFor('ana'), canvas, 'the tile keeps its canvas')

  player.push('ana', 2, false, delta)
  t.is(FakeDecoder.all[1].decoded.length, 0, 'a delta frame waits for the keyframe')
  player.push('ana', 3, true, key)
  t.is(FakeDecoder.all[1].decoded.length, 1, 'the keyframe starts the new decoder')

  FakeDecoder.all[1].state = 'closed'
  t.execution(
    () => player.push('ana', 4, false, delta),
    'a frame on a closed decoder does not throw'
  )
  player.push('ana', 5, true, key)
  t.is(FakeDecoder.all.length, 2, 'not rebuilt again within the second')
  clock.now += 1000
  player.push('ana', 6, true, key)
  t.is(FakeDecoder.all.length, 3)
  t.is(FakeDecoder.all[2].decoded.length, 1, 'and the keyframe is decoded by the new one')

  const huge = vp8Key()
  huge[6] = 0xff
  huge[7] = 0x3f
  player.push('ana', 7, true, huge)
  t.is(FakeDecoder.all[2].decoded.length, 1, 'an oversized keyframe is dropped')

  FakeDecoder.all[2].throws = true
  t.execution(() => player.push('ana', 8, true, key), 'a refused frame does not throw')
  t.is(reported.calls.length, 1, 'it is reported')
  player.close()
})

test('a camera encoder that errors is rebuilt, a bad frame costs only itself, and a hopeless one is reported', async (t) => {
  const encoders = []
  class FakeEncoder {
    constructor(init) {
      this.init = init
      this.state = 'unconfigured'
      this.encodeQueueSize = 0
      this.encoded = []
      this.configs = []
      encoders.push(this)
    }

    configure(config) {
      this.configs.push(config)
      this.state = 'configured'
    }

    encode(frame, options) {
      if (this.state === 'closed') throw new Error('InvalidStateError')
      if (this.throws) throw new Error('bad frame')
      this.encoded.push(options)
    }

    close() {
      this.state = 'closed'
    }

    fail() {
      this.state = 'closed'
      this.init.error(new Error('encoder failed'))
    }
  }
  const waiting = []
  const buffered = []
  const reader = {
    read: () =>
      buffered.length
        ? Promise.resolve({ value: buffered.shift(), done: false })
        : new Promise((resolve) => waiting.push(resolve)),
    cancel: () => Promise.resolve()
  }
  let taken = 0
  const feed = async () => {
    taken += 41667
    const frame = {
      timestamp: taken,
      displayWidth: 640,
      displayHeight: 360,
      closed: false,
      close() {
        this.closed = true
      }
    }
    if (waiting.length) waiting.shift()({ value: frame, done: false })
    else buffered.push(frame)
    await tick()
    return frame
  }
  const { reported, scope } = cameraModule({
    VideoEncoder: FakeEncoder,
    MediaStreamTrackProcessor: class {
      constructor() {
        this.readable = { getReader: () => reader }
      }
    }
  })
  const { startVideo } = load('media/camera.js', scope, ['startVideo'])
  const broken = spy()
  const clone = {
    ended: false,
    stop() {
      clone.ended = true
      for (const resolve of waiting.splice(0)) resolve({ value: undefined, done: true })
    }
  }
  const stream = { getVideoTracks: () => [{ clone: () => clone }] }
  const video = startVideo(
    stream,
    () => {},
    { bitrate: 1, framerate: 24, keyEvery: 72, maxWidth: 1280 },
    { onBroken: broken }
  )

  let frame = await feed()
  t.is(encoders.length, 1)
  t.is(encoders[0].encoded.length, 1, 'the first frame is encoded')
  t.ok(frame.closed, 'and closed')

  encoders[0].fail()
  frame = await feed()
  t.is(encoders.length, 2, 'after an error a new encoder takes over on the next frame')
  t.is(encoders[1].encoded.length, 1)
  t.ok(encoders[1].encoded[0].keyFrame, 'starting with a keyframe')
  t.ok(frame.closed)

  encoders[1].throws = true
  frame = await feed()
  t.ok(frame.closed, 'a frame that cannot be encoded is still closed')
  t.is(reported.calls.length, 1, 'and reported')
  encoders[1].throws = false
  const last = encoders.length - 1
  await feed()
  t.ok(encoders[last].encoded.length > 0, 'the loop went on to the next frame')

  for (let i = 0; i < 3; i++) {
    encoders[encoders.length - 1].fail()
    await feed()
  }
  t.ok(broken.calls.length >= 1, 'a codec that keeps failing is reported to the caller')
  t.ok(clone.ended, 'and its clone of the track ends, so no frame piles up unread')
  video.stop()
})

class FakeAudioDecoder extends FakeDecoder {}

function voiceModule({ encoderClass = null } = {}) {
  const nodes = []
  const denoised = []
  FakeAudioDecoder.all = []
  const reported = spy()
  const clock = fakeClock()
  class Context {
    constructor() {
      this.audioWorklet = { addModule: () => Promise.resolve() }
      this.destination = {}
    }

    resume() {
      return Promise.resolve()
    }

    close() {
      return Promise.resolve()
    }

    createMediaStreamSource() {
      return { connect() {} }
    }
  }
  const scope = {
    ...mediaImports(),
    connectDenoised: (context, source, sink, options) => {
      denoised.push(options)
      source.connect(sink)
    },
    Date: clock.Date,
    performance: clock.performance,
    window: {
      AudioContext: Context,
      AudioWorkletNode: class {
        constructor() {
          this.port = { postMessage() {} }
          nodes.push(this)
        }

        connect() {}
        disconnect() {}
      },
      AudioDecoder: FakeAudioDecoder,
      AudioEncoder: encoderClass,
      EncodedAudioChunk: class {
        constructor(init) {
          Object.assign(this, init)
        }
      },
      AudioData: class {
        close() {}
      }
    },
    levelOf: () => 0.5,
    useSpeaker: () => Promise.resolve(),
    createVad: () => ({ push() {}, reset() {} }),
    toBase64: () => '',
    fromBase64: () => new Uint8Array(),
    report: reported
  }
  const reorder = load('media/reorder.js', {}, ['createReorder'])
  scope.createReorder = reorder.createReorder
  return { scope, nodes, reported, clock, denoised }
}

test('a lost voice frame is played from the one before it, joined and fading, not as silence', async (t) => {
  const { scope, nodes } = voiceModule()
  const { createPlayer, concealed } = load('media/voice.js', scope, ['createPlayer', 'concealed'])
  const player = await createPlayer(() => {})
  const bytes = new Uint8Array(70)
  for (const seq of [1, 2, 4, 5]) player.push('ana', seq, 0, bytes)
  const posted = []
  const [node] = nodes
  node.port.postMessage = (samples) => posted.push(Float32Array.from(samples))
  const wave = (start) => (samples) => {
    for (let i = 0; i < samples.length; i++) samples[i] = 0.5 * Math.sin((start + i) / 20)
  }
  const [decoder] = FakeAudioDecoder.all
  for (const start of [0, 960, 2880]) {
    decoder.init.output({ numberOfFrames: 960, copyTo: wave(start), close() {} })
  }
  t.is(posted.length, 4, 'two frames heard, the lost one, then the next')
  const [, before, lost] = posted
  t.is(lost[0], before[959], 'it starts where the last one ended: no click')
  const rms = (samples) => Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length)
  t.ok(rms(lost) > 0.5 * rms(before), 'and it is heard, not silence')
  t.ok(rms(lost.subarray(860)) < rms(lost.subarray(0, 100)), 'fading')
  t.ok(Math.abs(lost[959]) < 0.01, 'down to nothing by the next frame')
  const [first, second] = [concealed(before, 0, 2), concealed(before, 1, 2)]
  t.ok(Math.abs(second[0] - first[959]) < 0.01, 'a second lost frame goes on from the first')
  t.ok(rms(second) < rms(first), 'quieter still')
  player.close()
})

test('a voice decoder that errors is rebuilt, and a bad packet costs only itself', async (t) => {
  const { scope, reported, clock } = voiceModule()
  const { createPlayer } = load('media/voice.js', scope, ['createPlayer'])
  const levels = []
  const player = await createPlayer((from, level) => levels.push([from, level]))
  const bytes = new Uint8Array(70)

  player.push('ana', 1, 0, bytes)
  t.is(FakeAudioDecoder.all.length, 1)
  t.is(FakeAudioDecoder.all[0].decoded.length, 1, 'the first packet is decoded')

  FakeAudioDecoder.all[0].fail()
  t.execution(() => player.push('ana', 2, 0, bytes), 'a packet on a dead decoder does not throw')
  t.is(FakeAudioDecoder.all.length, 2, 'the next packet builds a new decoder')
  t.is(FakeAudioDecoder.all[1].decoded.length, 1, 'and is decoded by it')

  FakeAudioDecoder.all[1].fail()
  player.push('ana', 3, 0, bytes)
  t.is(FakeAudioDecoder.all.length, 2, 'not rebuilt again within the second')
  clock.now += 1000
  player.push('ana', 4, 0, bytes)
  t.is(FakeAudioDecoder.all.length, 3, 'a second later, a new one')
  t.is(FakeAudioDecoder.all[2].decoded.length, 1, 'which decodes')

  const audio = {
    numberOfFrames: 960,
    closed: false,
    copyTo(samples) {
      samples.fill(0.1)
    },
    close() {
      this.closed = true
    }
  }
  FakeAudioDecoder.all[2].init.output(audio)
  t.ok(audio.closed, 'decoded audio is always closed')
  t.ok(levels.length > 0, 'and lights the tile')

  FakeAudioDecoder.all[2].throws = true
  t.execution(() => player.push('ana', 5, 0, bytes), 'a refused packet does not throw')
  t.is(reported.calls.length, 1, 'it is reported once')
  player.close()
})

test('a voice encoder that errors is rebuilt, and one that keeps failing is reported', async (t) => {
  const encoders = []
  class FakeAudioEncoder {
    constructor(init) {
      this.init = init
      this.state = 'unconfigured'
      this.encoded = 0
      encoders.push(this)
    }

    configure() {
      this.state = 'configured'
    }

    encode() {
      if (this.state === 'closed') throw new Error('InvalidStateError')
      this.encoded++
    }

    close() {
      this.state = 'closed'
    }

    fail() {
      this.state = 'closed'
      this.init.error(new Error('encoder failed'))
    }
  }
  const { scope, nodes, denoised } = voiceModule({ encoderClass: FakeAudioEncoder })
  const { startSending } = load('media/voice.js', scope, ['startSending'])
  const broken = spy()
  const onSlow = () => {}
  const sender = await startSending({}, () => {}, { onBroken: broken, onSlow })
  t.is(denoised[0].onSlow, onSlow, 'the denoiser can say the computer is too slow')
  const capture = nodes[0]
  const piece = () => capture.port.onmessage({ data: new Float32Array(960) })

  piece()
  t.is(encoders[0].encoded, 1, 'a piece is encoded')

  encoders[0].fail()
  t.is(encoders.length, 2, 'an encoder that failed is replaced')
  piece()
  t.is(encoders[1].encoded, 1, 'and the voice goes on')

  encoders[1].fail()
  encoders[2].fail()
  t.is(broken.calls.length, 1, 'three errors in a row are given up on, and the caller is told')
  t.execution(() => piece(), 'pieces after that are dropped quietly')
  sender.stop()
})

test('no worklet means the audio context is let go, not leaked', async (t) => {
  const { scope } = voiceModule()
  let closed = 0
  scope.window.AudioContext = class {
    constructor() {
      this.audioWorklet = {
        addModule: () => Promise.reject(new Error('no module'))
      }
    }

    close() {
      closed++
      return Promise.resolve()
    }
  }
  const { startSending } = load('media/voice.js', scope, ['startSending'])
  await t.exception(
    startSending({}, () => {}),
    /no module/
  )
  t.is(closed, 1, 'the context was closed')
})
