const test = require('brittle')
const fs = require('fs')
const path = require('path')

// The renderer's camera runs on web streams, which Bare doesn't have
const noStreams = typeof ReadableStream === 'undefined'

// 16c: "A VideoFrame was garbage collected without being closed", seen once at the end of a call.
// renderer/js/media/camera.js reads the camera (or a shared screen) frame by frame; every frame it
// read was closed, but stop() cancelled the reader, and cancelling a stream drops the frames still
// queued in it without closing them. Now it reads a clone of the track it owns, stop() ends the
// clone, and the loop reads out and closes what was queued. Here a stand-in processor queues frames
// in a real ReadableStream and closes it when its track ends, as Chromium's does

const ROOT = path.join(__dirname, '..', 'renderer', 'js')
const plain = (file) =>
  fs
    .readFileSync(path.join(ROOT, file), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export /gm, '')

function loadCamera(window) {
  const source = [plain('media/adapt.js'), plain('media/guard.js'), plain('media/camera.js')].join(
    '\n'
  )
  // eslint-disable-next-line no-new-func
  return new Function(
    'window',
    'report',
    'openCameraStream',
    source + '\nreturn { startVideo, CAMERA, SCREEN }'
  )(window, () => {}, null)
}

// Frames as a camera at 24 a second takes them (VideoFrame.timestamp, µs; a shared screen's 10 a
// second, `every` 100000): the encoder takes at most the track's frame rate, by when each was
// taken (adapt.js createPace)
let clock = 0
function frame(name, every = 41667) {
  clock += every
  return {
    name,
    timestamp: clock,
    displayWidth: 640,
    displayHeight: 360,
    closed: false,
    close() {
      this.closed = true
    }
  }
}

// A track whose clones feed a processor; ending a clone closes its stream after what it holds
function camera() {
  const clones = []
  const track = {
    clone() {
      let controller = null
      const clone = {
        ended: false,
        readable: new ReadableStream(
          {
            start(c) {
              controller = c
            }
          },
          { highWaterMark: 16 }
        ),
        push: (one) => controller.enqueue(one),
        stop() {
          if (clone.ended) return
          clone.ended = true
          controller.close()
        }
      }
      clones.push(clone)
      return clone
    }
  }
  return { stream: { getVideoTracks: () => [track] }, clones }
}

function encoders({ fail = false } = {}) {
  const made = []
  class VideoEncoder {
    constructor({ output, error }) {
      this.state = 'unconfigured'
      this.encodeQueueSize = 0
      this.output = output
      this.error = error
      this.encoded = []
      made.push(this)
    }

    configure() {
      this.state = 'configured'
    }

    encode(one) {
      if (fail) {
        this.state = 'closed'
        this.error(new Error('the codec gave up'))
        return
      }
      this.encoded.push(one.name)
    }

    close() {
      this.state = 'closed'
    }
  }
  return { VideoEncoder, made }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

test(
  'should close every frame, the ones still queued when the call ends too (16c)',
  { skip: noStreams },
  async (t) => {
    const { stream, clones } = camera()
    const { VideoEncoder, made } = encoders()
    const window = {
      VideoEncoder,
      MediaStreamTrackProcessor: function ({ track }) {
        return { readable: track.readable }
      }
    }
    const { startVideo, CAMERA } = loadCamera(window)
    const video = startVideo(stream, () => {}, CAMERA)
    t.is(clones.length, 1, 'it reads a clone of the track, its own')
    const sent = [frame('a'), frame('b')]
    for (const one of sent) clones[0].push(one)
    await settle()
    t.alike(made[0].encoded, ['a', 'b'], 'the frames went to the encoder')
    t.ok(
      sent.every((one) => one.closed),
      'and each was closed once it was in'
    )

    // The call ends with frames still queued: none of them is left unclosed
    const queued = [frame('c'), frame('d'), frame('e')]
    for (const one of queued) clones[0].push(one)
    video.stop()
    await settle()
    t.ok(clones[0].ended, 'stop() ends the clone')
    t.ok(
      queued.every((one) => one.closed),
      'every frame queued at the end is closed'
    )
    t.alike(made[0].encoded, ['a', 'b'], 'none of them encoded after stop()')
    t.is(made[0].state, 'closed', 'and the encoder is let go')
  }
)

test(
  'should close the frames that keep coming once the encoder was given up on (16c)',
  { skip: noStreams },
  async (t) => {
    const { stream, clones } = camera()
    const { VideoEncoder } = encoders({ fail: true })
    let broken = 0
    const window = {
      VideoEncoder,
      MediaStreamTrackProcessor: function ({ track }) {
        return { readable: track.readable }
      }
    }
    const { startVideo, CAMERA } = loadCamera(window)
    startVideo(stream, () => {}, CAMERA, { onBroken: () => broken++ })
    const frames = Array.from({ length: 6 }, (_, i) => frame('f' + i))
    for (const one of frames) {
      if (!clones[0].ended) clones[0].push(one)
      await settle()
    }
    t.is(broken, 1, 'it says once that the camera stopped sending')
    t.ok(clones[0].ended, 'its clone ends, so nothing piles up')
    t.ok(
      frames.filter((one) => one.name < 'f3').every((one) => one.closed),
      'every frame it read is closed'
    )
  }
)

test(
  'should encode at most 24 frames a second of a camera that gives 30 (1.0.18b)',
  { skip: noStreams },
  async (t) => {
    const { stream, clones } = camera()
    const { VideoEncoder, made } = encoders()
    const window = {
      VideoEncoder,
      MediaStreamTrackProcessor: function ({ track }) {
        return { readable: track.readable }
      }
    }
    const { startVideo, CAMERA } = loadCamera(window)
    const video = startVideo(stream, () => {}, CAMERA)
    // two seconds of a camera at 30, read in one go (the loop catching up): paced by when each
    // frame was taken, not by when it was read
    const frames = Array.from({ length: 60 }, (_, i) => frame('f' + i, 33333))
    for (const one of frames) clones[0].push(one)
    await settle()
    t.is(made[0].encoded.length, 48, '24 a second went to the encoder')
    t.ok(
      frames.every((one) => one.closed),
      'and every frame was closed, the ones left out too'
    )
    const counts = video.take()
    t.is(counts.read, 60, 'all were read')
    t.is(counts.dropped, 0, 'the ones left out on purpose are not dropped ones')
    video.stop()
  }
)

test('should let the clone go when no processor can read it', { skip: noStreams }, (t) => {
  const { stream, clones } = camera()
  const { VideoEncoder } = encoders()
  const window = {
    VideoEncoder,
    MediaStreamTrackProcessor: function () {
      throw new Error('no processor here')
    }
  }
  const { startVideo, CAMERA } = loadCamera(window)
  t.exception(() => startVideo(stream, () => {}, CAMERA), /no processor/)
  t.ok(clones[0].ended)
})

test(
  'should send nothing while nobody takes the camera, and less to each as more do (1.0.15)',
  { skip: noStreams },
  async (t) => {
    const { stream, clones } = camera()
    const made = []
    class VideoEncoder {
      constructor() {
        this.state = 'unconfigured'
        this.encodeQueueSize = 0
        this.encoded = []
        this.configs = []
        made.push(this)
      }

      configure(config) {
        this.state = 'configured'
        this.configs.push(config)
      }

      encode(one, { keyFrame }) {
        this.encoded.push(one.name + (keyFrame ? '*' : ''))
      }

      close() {
        this.state = 'closed'
      }
    }
    const window = {
      VideoEncoder,
      MediaStreamTrackProcessor: function ({ track }) {
        return { readable: track.readable }
      }
    }
    let now = 1000
    const clock = { now: () => now }
    const source = [plain('media/adapt.js'), plain('media/guard.js'), plain('media/camera.js')]
    // eslint-disable-next-line no-new-func
    const { startVideo, CAMERA } = new Function(
      'window',
      'report',
      'openCameraStream',
      'Date',
      source.join('\n') + '\nreturn { startVideo, CAMERA }'
    )(window, () => {}, null, clock)
    const video = startVideo(stream, () => {}, CAMERA)
    const push = async (name) => {
      const one = frame(name)
      clones[0].push(one)
      await settle()
      return one
    }
    await push('a')
    t.alike(made[0].encoded, ['a*'], 'the first frame, a keyframe')
    video.noteAudience(0)
    const idle = await push('b')
    t.alike(made[0].encoded, ['a*'], 'nobody takes it: nothing is encoded')
    t.ok(idle.closed, 'and the frame is closed all the same')
    video.requestKeyframe()
    now += 100
    await push('c')
    t.alike(made[0].encoded, ['a*', 'c*'], 'someone takes it again: a keyframe first')
    const last = () => made[0].configs.at(-1)
    video.noteAudience(40)
    t.is(last().bitrate, 150000, 'forty take it: each gets less, at once')
    t.is(last().width, 640, 'a smaller picture waits a moment, so it does not flap')
    now += 3000
    video.noteAudience(40)
    now += 100
    await push('d')
    t.is(last().width, 640, 'still waiting')
    now += 2000
    video.noteAudience(40)
    now += 100
    await push('e')
    const config = last()
    t.alike(
      { width: config.width, framerate: config.framerate, bitrate: config.bitrate },
      { width: 480, framerate: 15, bitrate: 150000 },
      'then a smaller picture and fewer frames'
    )
    t.is(made[0].encoded.at(-1), 'e*', 'which starts with a keyframe')
    now += 10
    await push('f')
    t.is(made[0].encoded.at(-1), 'e*', 'a frame sooner than 15 a second is skipped')
    now += 70
    await push('g')
    t.is(made[0].encoded.at(-1), 'g')
    const configs = made[0].configs.length
    video.noteAudience('x')
    video.noteAudience(2)
    video.noteAudience(2)
    t.is(made[0].configs.length, configs, 'back to a few: it waits again before it grows')
    video.stop()
  }
)

test(
  'should count the frames it read, the encoder put out and the ones it dropped (1.0.18)',
  { skip: noStreams },
  async (t) => {
    const { stream, clones } = camera()
    const made = []
    class VideoEncoder {
      constructor({ output }) {
        this.state = 'unconfigured'
        this.encodeQueueSize = 0
        this.output = output
        made.push(this)
      }

      configure() {
        this.state = 'configured'
      }

      encode(one) {
        if (one.name === 'bad') throw new Error('a size the codec refuses')
        this.output({ byteLength: 1, type: 'key', copyTo: () => {} })
      }

      close() {
        this.state = 'closed'
      }
    }
    const window = {
      VideoEncoder,
      MediaStreamTrackProcessor: function ({ track }) {
        return { readable: track.readable }
      }
    }
    const { startVideo, SCREEN } = loadCamera(window)
    const screen = startVideo(stream, () => {}, SCREEN)
    for (const name of ['a', 'b', 'bad']) clones[0].push(frame(name, 100000))
    await settle()
    made[0].encodeQueueSize = 3 // behind: what comes now is dropped
    for (const name of ['c', 'd']) clones[0].push(frame(name, 100000))
    await settle()
    const first = screen.take()
    t.alike(
      { read: first.read, encoded: first.encoded, dropped: first.dropped },
      { read: 5, encoded: 2, dropped: 3 },
      'five read, two out of the encoder, one refused and two while it was behind'
    )
    t.ok(Number.isInteger(first.ms) && first.ms >= 0, 'over the ms since it started')
    const second = screen.take()
    t.alike(
      { read: second.read, encoded: second.encoded, dropped: second.dropped },
      { read: 0, encoded: 0, dropped: 0 },
      'each take starts over'
    )
    // nobody takes it: what comes is read and left out on purpose, neither encoded nor dropped
    made[0].encodeQueueSize = 0
    screen.noteAudience(0)
    clones[0].push(frame('e'))
    await settle()
    const idle = screen.take()
    t.alike(
      { read: idle.read, encoded: idle.encoded, dropped: idle.dropped },
      { read: 1, encoded: 0, dropped: 0 }
    )
    screen.stop()
    clones[0].push = () => {} // ended
    await settle()
    t.is(screen.take().read, 0, 'what is read out after stop() is not counted')
  }
)
