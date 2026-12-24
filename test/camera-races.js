const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const ROOM = 'e'.repeat(64)
const GONE = 'The camera went away. Plug it back in, or pick another one.'

class Track {
  constructor(kind, deviceId) {
    this.listeners = new Map()
    this.kind = kind
    this.deviceId = deviceId
    this.label = kind === 'video' ? 'FaceTime HD Camera' : 'MacBook Pro Microphone'
    this.readyState = 'live'
    this.muted = false
    this.enabled = true
    this.closeReader = null
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type).add(fn)
  }

  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn)
  }

  dispatchEvent(event) {
    for (const fn of [...(this.listeners.get(event.type) || [])]) fn.call(this, event)
  }

  stop() {
    this.readyState = 'ended'
    this.closeReader?.()
  }

  end() {
    this.stop()
    this.dispatchEvent(new Event('ended'))
  }

  getSettings() {
    return { deviceId: this.deviceId }
  }

  clone() {
    return new Track(this.kind, this.deviceId)
  }
}

function streamOf(tracks) {
  return {
    getTracks: () => [...tracks],
    getVideoTracks: () => tracks.filter((track) => track.kind === 'video'),
    getAudioTracks: () => tracks.filter((track) => track.kind === 'audio'),
    addTrack: (track) => tracks.push(track),
    removeTrack: (track) => tracks.splice(tracks.indexOf(track), 1)
  }
}

const live = (stream) => stream.getTracks().every((track) => track.readyState === 'live')
const ended = (stream) => stream.getTracks().every((track) => track.readyState === 'ended')

function fakeMedia() {
  const asked = []
  navigator.mediaDevices.enumerateDevices = () =>
    Promise.resolve([
      { kind: 'videoinput', deviceId: 'cam-1', label: 'FaceTime HD Camera' },
      { kind: 'videoinput', deviceId: 'cam-2', label: 'iPhone Camera' },
      { kind: 'audioinput', deviceId: 'default', label: 'Default - MacBook Pro Microphone' }
    ])
  navigator.mediaDevices.getUserMedia = (constraints) =>
    new Promise((resolve, reject) => {
      const camera = constraints.video?.deviceId?.exact || 'cam-1'
      const ask = {
        video: !!constraints.video,
        audio: !!constraints.audio,
        camera,
        stream: null,
        answer() {
          const tracks = []
          if (ask.video) tracks.push(new Track('video', camera))
          if (ask.audio) tracks.push(new Track('audio', 'default'))
          ask.stream = streamOf(tracks)
          resolve(ask.stream)
          return ask.stream
        },
        fail(name) {
          reject(Object.assign(new Error(name), { name }))
        }
      }
      asked.push(ask)
    })
  return {
    asked,
    cameras: () => asked.filter((ask) => ask.video),
    mics: () => asked.filter((ask) => ask.audio && !ask.video)
  }
}

async function bootRoom(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  const quietError = console.error
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  console.error = () => {}
  const app = await boot()
  const opened = []
  app.opened = (fn) => opened.push(fn)
  t.teardown(() => {
    for (const fn of opened) fn()
    console.log = quiet
    console.error = quietError
    app.close()
  })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [{ key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true }]
  })
  await app.settle(20)
  return app
}

function sentOf(app, type) {
  return app.ipc.sent
    .map(({ data }) => {
      try {
        return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
      } catch {
        return null
      }
    })
    .filter((message) => message?.type === type)
}

test(
  'should keep one camera and one microphone open in the lobby, however fast they turn',
  { skip: isBare },
  async (t) => {
    const app = await bootRoom(t)
    const media = fakeMedia()
    const { openLobby } = await app.load('js/views/call/lobby.js')
    const root = document.createElement('div')
    document.body.append(root)
    let joined = null
    const lobby = openLobby(root, {
      room: { id: ROOM, name: 'Room' },
      people: [],
      camera: true,
      onJoin: (handed) => (joined = handed),
      onCancel() {}
    })
    let closed = false
    app.opened(() => {
      if (!closed) lobby.close()
      joined?.mic?.stop()
    })
    await app.settle(5)
    t.is(media.cameras().length, 1, 'the camera is asked for')
    t.is(media.mics().length, 1, 'and the microphone')
    const [micToggle, camToggle] = root.querySelectorAll('.lobby__toggle')
    const preview = root.querySelector('.lobby__video')

    camToggle.click()
    camToggle.click()
    await app.settle(5)
    t.is(media.cameras().length, 2, 'a second camera is asked for')
    const newer = media.cameras()[1].answer()
    await app.settle(5)
    const older = media.cameras()[0].answer()
    await app.settle(5)
    t.ok(ended(older), 'the older camera, back last, is let go')
    t.ok(live(newer), 'the newer one stays open')
    t.is(preview.srcObject, newer, 'and is the one shown')

    const select = root.querySelectorAll('.lobby__select')[1]
    select.value = 'cam-2'
    select.dispatchEvent(new Event('change'))
    select.dispatchEvent(new Event('change'))
    await app.settle(5)
    t.ok(ended(newer), 'picking another camera stops the one open')
    t.is(media.cameras().length, 4)
    const third = media.cameras()[2].answer()
    await app.settle(5)
    t.ok(ended(third), 'an open a newer one replaced is let go as it comes')
    const fourth = media.cameras()[3].answer()
    await app.settle(5)
    t.ok(live(fourth))
    t.is(preview.srcObject, fourth)

    micToggle.click()
    micToggle.click()
    await app.settle(5)
    t.is(media.mics().length, 2)
    const firstMic = media.mics()[0].answer()
    await app.settle(5)
    const secondMic = media.mics()[1].answer()
    await app.settle(5)
    t.ok(ended(firstMic), 'the older microphone is let go')
    t.ok(live(secondMic), 'the newer one stays open')

    camToggle.click()
    camToggle.click()
    select.dispatchEvent(new Event('change'))
    await app.settle(5)
    t.ok(ended(fourth))
    t.is(media.cameras().length, 6)
    const fifth = media.cameras()[5].answer()
    await app.settle(5)
    media.cameras()[4].fail('NotReadableError')
    await app.settle(5)
    const offText = () => root.querySelector('.lobby__off-text').textContent
    t.ok(live(fifth))
    t.ok(root.querySelector('.lobby__preview').classList.contains('is-live'), 'still live')
    t.is(offText(), 'Opening your camera…', 'with no error set over it')

    fifth.getVideoTracks()[0].end()
    await app.settle(5)
    t.ok(ended(fifth))
    t.is(preview.srcObject, null)
    t.absent(root.querySelector('.lobby__preview').classList.contains('is-live'))
    t.is(offText(), GONE, 'the preview says the camera went away')

    root.querySelector('.lobby__join').click()
    await app.settle(5)
    t.ok(joined, 'Join still works')
    t.is(joined.camera, null, 'with no camera')
    t.is(joined.mic.stream, secondMic, 'and the microphone that is open')

    lobby.close({ handedOver: true })
    closed = true
    await app.settle(5)
    t.ok(live(secondMic), 'the call has the microphone now')
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)

test(
  'should stop a video message whose camera goes, or whose window hides',
  { skip: isBare },
  async (t) => {
    const app = await bootRoom(t)
    const media = fakeMedia()
    const dom = require('./helpers/fake-dom.js')
    const recorders = []
    window.MediaRecorder = class {
      static isTypeSupported() {
        return true
      }

      constructor(stream) {
        this.stream = stream
        this.state = 'inactive'
        recorders.push(this)
      }

      start() {
        this.state = 'recording'
      }

      stop() {
        if (this.state === 'inactive') return
        this.state = 'inactive'
        setTimeout(() => {
          this.ondataavailable?.({ data: new Blob(['webm']) })
          this.onstop?.()
        })
      }
    }
    window.MediaSource = class extends EventTarget {
      readyState = 'closed'
    }
    const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    URL.createObjectURL = () => 'blob:take'
    URL.revokeObjectURL = () => {}
    dom.FakeElement.prototype.captureStream = () => streamOf([new Track('video', 'canvas')])
    app.opened(() => {
      URL.createObjectURL = urls.create
      URL.revokeObjectURL = urls.revoke
      delete dom.FakeElement.prototype.captureStream
      delete window.MediaRecorder
      delete window.MediaSource
    })

    const recorder = await app.load('js/views/chat/recorder.js')
    const panel = document.querySelector('.recorder')
    const status = () => document.querySelector('.recorder__status').textContent
    async function ready() {
      recorder.openRecorder({ id: ROOM, name: 'Room' }, { mode: 'video' })
      await app.settle(5)
      const stream = media.cameras().at(-1).answer()
      await app.settle(5)
      document.querySelector('.recorder__preview').dispatchEvent(new Event('loadeddata'))
      await app.settle(900)
      t.is(panel.dataset.state, 'ready')
      document.querySelector('.recorder__record').click()
      await app.settle(5)
      t.is(panel.dataset.state, 'recording')
      return stream
    }

    const first = await ready()
    t.is(
      recorders.at(-1).stream === first,
      false,
      'a camera that faces you records through the mirror'
    )
    first.getVideoTracks()[0].end()
    await app.settle(20)
    t.is(recorders.at(-1).state, 'inactive', 'the recorder stopped')
    t.is(panel.dataset.state, 'review', 'what it recorded waits for Send')
    t.is(status(), 'The camera went away, so it stopped there.')
    t.is(sentOf(app, 'clip-start').length, 0, 'nothing sent')
    recorder.cancel()
    await app.settle(5)
    t.ok(panel.hidden)
    t.ok(ended(first), 'and the microphone goes with the panel')

    const second = await ready()
    second.getAudioTracks()[0].end()
    await app.settle(20)
    t.is(panel.dataset.state, 'review')
    t.is(status(), 'The microphone went away, so it stopped there.')
    recorder.cancel()
    await app.settle(5)

    const third = await ready()
    document.hidden = true
    document.visibilityState = 'hidden'
    document.documentElement.dispatchEvent(new Event('doc:visibilitychange'))
    await app.settle(20)
    document.hidden = false
    document.visibilityState = 'visible'
    t.is(panel.dataset.state, 'review')
    t.is(status(), 'Capy’s window was hidden, so it stopped there.')
    recorder.cancel()
    await app.settle(5)
    t.ok(ended(third))

    const fourth = await ready()
    document.querySelector('.recorder__record').click()
    fourth.getVideoTracks()[0].end()
    await app.settle(20)
    t.is(panel.dataset.state, 'review')
    t.ok(
      status().endsWith(' · Nothing goes to Room until you press Send.'),
      'a plain Stop, said as one'
    )
    recorder.cancel()
    await app.settle(5)

    const before = recorders.length
    fourth.getAudioTracks()[0].dispatchEvent(new Event('ended'))
    document.documentElement.dispatchEvent(new Event('doc:visibilitychange'))
    await app.settle(20)
    t.ok(panel.hidden, 'the panel stays closed')
    t.is(recorders.length, before)
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)

test('should tell which device a video message was refused', { skip: isBare }, async (t) => {
  const app = await bootRoom(t)
  const media = fakeMedia()
  const recorder = await app.load('js/views/chat/recorder.js')
  const panel = document.querySelector('.recorder')
  const status = () => document.querySelector('.recorder__status').textContent

  recorder.openRecorder({ id: ROOM, name: 'Room' }, { mode: 'video' })
  await app.settle(5)
  media.cameras().at(-1).fail('NotAllowedError')
  await app.settle(5)
  const probe = media.cameras().at(-1)
  t.is(probe.audio, false, 'the camera is asked for alone')
  const alone = probe.answer()
  await app.settle(5)
  t.ok(ended(alone), 'and let go at once')
  t.is(panel.dataset.state, 'error')
  t.is(
    status(),
    "Capy can't use the microphone. Allow it in System Settings → Privacy & Security → Microphone.",
    'the microphone is the one to allow'
  )
  recorder.cancel()
  await app.settle(5)

  recorder.openRecorder({ id: ROOM, name: 'Room' }, { mode: 'video' })
  await app.settle(5)
  media.cameras().at(-1).fail('NotAllowedError')
  await app.settle(5)
  media.cameras().at(-1).fail('NotAllowedError')
  await app.settle(5)
  t.is(
    status(),
    "Capy can't use the camera. Allow it in System Settings → Privacy & Security → Camera."
  )
  recorder.cancel()
  await app.settle(5)

  const asked = media.asked.length
  recorder.openRecorder({ id: ROOM, name: 'Room' }, { mode: 'photo' })
  await app.settle(5)
  media.cameras().at(-1).fail('NotAllowedError')
  await app.settle(5)
  t.is(media.asked.length, asked + 1, 'no second ask')
  t.is(
    status(),
    "Capy can't use the camera. Allow it in System Settings → Privacy & Security → Camera."
  )
  recorder.cancel()
  t.alike(app.uncaught, [], 'nothing thrown')
})

test(
  'should not open in a later call the microphone asked for in one that was left',
  { skip: isBare },
  async (t) => {
    const app = await bootRoom(t)
    const media = fakeMedia()
    const events = await app.load('js/events.js')
    const call = await app.load('js/views/call/mic.js')
    const join = async () => {
      events.emit('open-call', { roomId: ROOM })
      await app.settle(10)
      media.mics().at(-1).fail('NotFoundError')
      await app.settle(5)
      document.querySelector('.lobby__join').click()
      await app.settle(20)
    }
    await join()
    t.is(sentOf(app, 'join-call').length, 1, 'in the call, its microphone off')
    document.querySelector('.call__mic').click()
    await app.settle(5)
    const asked = media.mics().at(-1)
    call.stopMic() // as leaving the call does
    const late = asked.answer()
    await app.settle(20)
    t.ok(ended(late), 'the late one is let go')
    t.is(call.mic, null, 'and never becomes the call’s')
    t.is(sentOf(app, 'audio').length, 0, 'nor sends a thing')
    document.querySelector('.call__mic').click()
    await app.settle(5)
    t.not(media.mics().at(-1), asked, 'the next one asks for its own')
    media.mics().at(-1).fail('NotFoundError')
    await app.settle(5)
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)

test(
  'should never run two of the call’s cameras, and say when it goes off',
  { skip: isBare },
  async (t) => {
    const app = await bootRoom(t)
    const media = fakeMedia()
    window.MediaStreamTrackProcessor = class {
      constructor({ track }) {
        this.readable = new ReadableStream({
          start(controller) {
            track.closeReader = () => controller.close()
          }
        })
      }
    }
    app.opened(() => delete window.MediaStreamTrackProcessor)
    const events = await app.load('js/events.js')
    const cameraSays = () => sentOf(app, 'camera').map((message) => message.on)

    events.emit('open-call', { roomId: ROOM })
    await app.settle(10)
    media.mics().at(-1).fail('NotFoundError')
    await app.settle(5)
    document.querySelector('.lobby__join').click()
    await app.settle(20)
    t.is(sentOf(app, 'join-call').length, 1, 'in the call')

    const button = () => document.querySelector('.call__camera')
    button().click()
    await app.settle(5)
    const first = media.cameras().at(-1).answer()
    await app.settle(5)
    t.alike(cameraSays(), [true], 'the camera is on for the others')

    const pick = async (at) => {
      document.querySelector('.call__caret--camera').click()
      await app.settle(5)
      const items = document.querySelectorAll('.call-devices__item')
      t.is(items.length, 2, 'both cameras are listed')
      items[at].click()
      await app.settle(5)
    }
    await pick(1)
    t.ok(ended(first), 'the one in use stops first')
    t.is(media.cameras().length, 2)
    t.absent(button().classList.contains('is-muted'), 'the camera is still on while it switches')
    button().click()
    await app.settle(5)
    t.is(media.cameras().length, 2, 'no second camera opens beside the switch')
    t.alike(cameraSays(), [true, false], 'the camera is off for the others')
    const switched = media.cameras()[1].answer()
    await app.settle(5)
    t.ok(ended(switched), 'and the switch, back after that, lets its camera go')
    t.ok(button().classList.contains('is-muted'))

    button().click()
    await app.settle(5)
    const on = media.cameras().at(-1).answer()
    await app.settle(5)
    t.alike(cameraSays(), [true, false, true])
    await pick(0)
    t.ok(ended(on))
    media.cameras().at(-1).fail('NotReadableError')
    await app.settle(5)
    t.alike(cameraSays(), [true, false, true, false], 'off for the others')
    t.ok(button().classList.contains('is-muted'), 'and off here')

    button().click()
    await app.settle(5)
    const second = media.cameras().at(-1).answer()
    await app.settle(5)
    t.alike(cameraSays(), [true, false, true, false, true])
    second.getVideoTracks()[0].end()
    await app.settle(5)
    t.alike(cameraSays(), [true, false, true, false, true, false])
    t.ok(document.body.textContent.includes(GONE), 'the call says the camera went away')

    button().click()
    await app.settle(5)
    const late = media.cameras().at(-1)
    events.emit('leave-call')
    await app.settle(5)
    const stream = late.answer()
    await app.settle(5)
    t.ok(ended(stream), 'a camera that comes back after the call is let go')
    t.alike(cameraSays(), [true, false, true, false, true, false], 'and nobody is told it is on')
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)

function fakeRecorder(app) {
  window.MediaRecorder = class extends EventTarget {
    static isTypeSupported() {
      return true
    }

    constructor(stream) {
      super()
      this.stream = stream
      this.state = 'inactive'
    }

    start() {
      this.state = 'recording'
    }

    stop() {
      this.state = 'inactive'
      setTimeout(() => this.dispatchEvent(new Event('stop')))
    }
  }
  app.opened(() => delete window.MediaRecorder)
}

test(
  'should say which device the system refused, with no camera opened to find out',
  { skip: isBare },
  async (t) => {
    const app = await bootRoom(t)
    const media = fakeMedia()
    let refused = { kind: 'microphone', restricted: false }
    globalThis.bridge.mediaAccess = (kinds) =>
      Promise.resolve(kinds.includes(refused.kind) ? refused : null)
    const recorder = await app.load('js/views/chat/recorder.js')
    const status = () => document.querySelector('.recorder__status').textContent

    recorder.openRecorder({ id: ROOM, name: 'Room' }, { mode: 'video' })
    await app.settle(10)
    t.is(media.asked.length, 0, 'no camera opened to tell which device it was')
    t.is(
      status(),
      "Capy can't use the microphone. Allow it in System Settings → Privacy & Security → Microphone."
    )
    recorder.cancel()
    await app.settle(5)

    refused = { kind: 'camera', restricted: true }
    recorder.openRecorder({ id: ROOM, name: 'Room' }, { mode: 'video' })
    await app.settle(10)
    t.is(media.asked.length, 0)
    t.is(
      status(),
      "Capy can't use the camera. It's turned off on this Mac by its administrator or by Screen Time.",
      'a camera a managed Mac turns off says so'
    )
    recorder.cancel()
    await app.settle(5)

    refused = { kind: 'microphone', restricted: true }
    recorder.openRecorder({ id: ROOM, name: 'Room' }, { mode: 'video' })
    await app.settle(10)
    t.is(media.asked.length, 0)
    t.is(
      status(),
      "Capy can't use the microphone. It's turned off on this Mac by its administrator or by Screen Time.",
      'and so does a microphone'
    )
    recorder.cancel()
    await app.settle(5)
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)

test(
  'should open one microphone for a voice message however often it is started',
  { skip: isBare },
  async (t) => {
    const app = await bootRoom(t)
    const media = fakeMedia()
    fakeRecorder(app)
    const voice = await app.load('js/views/chat/voice-record.js')
    const room = { id: ROOM }

    const first = voice.startRecording(room)
    const second = voice.startRecording(room)
    await app.settle(5)
    t.is(media.mics().length, 1, 'a second press while the microphone opens asks nothing')
    const stream = media.mics()[0].answer()
    await Promise.all([first, second])
    t.is(voice.voiceState(), 'recording')
    voice.discardVoice()
    t.ok(ended(stream))

    const third = voice.startRecording(room)
    await app.settle(5)
    voice.discardVoice()
    const late = media.mics().at(-1).answer()
    t.is(await third, false, 'and it says it did not start')
    t.ok(ended(late), 'a microphone that opens after a discard is let go')
    t.is(voice.voiceState(), 'idle')

    const refused = voice.startRecording(room).catch((err) => err.name)
    await app.settle(5)
    t.ok(voice.isRecording(), 'a voice message still opening holds the microphone')
    media.mics().at(-1).fail('NotAllowedError')
    t.is(await refused, 'NotAllowedError')
    t.absent(voice.isRecording())
    const asked = media.mics().length
    const retry = voice.startRecording(room)
    await app.settle(5)
    t.is(media.mics().length, asked + 1, 'a refused microphone can be asked again')
    media.mics().at(-1).answer()
    await retry
    voice.discardVoice()

    voice.startRecording(room)
    await app.settle(5)
    voice.discardVoice()
    const stuck = media.mics().length
    const fresh = voice.startRecording(room)
    await app.settle(5)
    t.is(
      media.mics().length,
      stuck + 1,
      'a microphone that never opens is not waited on after Delete'
    )
    media.mics().at(-1).answer()
    t.is(await fresh, true)
    voice.discardVoice()

    const a = voice.startRecording(room)
    await app.settle(5)
    voice.discardVoice()
    const b = voice.startRecording(room)
    await app.settle(5)
    media.mics().at(-2).answer()
    await a
    const count = media.mics().length
    voice.startRecording(room)
    await app.settle(5)
    t.is(
      media.mics().length,
      count,
      'an open let go late leaves the newer one holding the microphone'
    )
    media.mics().at(-1).answer()
    await b
    voice.discardVoice()

    const c = voice.startRecording(room)
    await app.settle(5)
    voice.discardVoice()
    media.mics().at(-1).fail('NotAllowedError')
    t.is(await c, false, 'a refusal after Delete is not said')

    const d = voice.startRecording(room)
    await app.settle(5)
    t.is(voice.voiceState(), 'recording', 'a microphone still opening shows as recording')
    const pressed = media.mics().length
    voice.stopRecording()
    await app.settle(5)
    t.is(media.mics().length, pressed, 'a second press while it opens asks nothing')
    const keptD = media.mics().at(-1).answer()
    await d
    t.absent(ended(keptD), 'and throws nothing away: the message records')
    voice.discardVoice()
    t.ok(ended(keptD))
    t.is(voice.voiceState(), 'idle')
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)

test(
  'should open one microphone for a voice comment however often it is pressed',
  { skip: isBare },
  async (t) => {
    const app = await bootRoom(t)
    const media = fakeMedia()
    fakeRecorder(app)
    const comments = await app.load('js/views/notes/comments.js')
    const view = comments.commentsView(
      ROOM,
      'call-1',
      {},
      { comments: [] },
      { render() {}, openTranscript() {} }
    )
    const mic = view.querySelector('.call-comments__mic')
    mic.click()
    mic.click()
    await app.settle(5)
    t.is(media.mics().length, 1, 'a second press while the microphone opens asks nothing')
    media.mics()[0].answer()
    await app.settle(5)
    comments.closeComments()

    const again = comments.commentsView(
      ROOM,
      'call-1',
      {},
      { comments: [] },
      { render() {}, openTranscript() {} }
    )
    again.querySelector('.call-comments__mic').click()
    await app.settle(5)
    comments.closeComments()
    const late = media.mics().at(-1).answer()
    await app.settle(5)
    t.ok(ended(late), 'a microphone that opens after the replay closed is let go')

    const toast = () => document.getElementById('toasts').textContent
    const third = comments.commentsView(
      ROOM,
      'call-1',
      {},
      { comments: [] },
      { render() {}, openTranscript() {} }
    )
    third.querySelector('.call-comments__mic').click()
    await app.settle(5)
    media.mics().at(-1).fail('NotAllowedError')
    await app.settle(5)
    t.is(
      toast(),
      "Capy can't use the microphone. Allow it in System Settings → Privacy & Security → Microphone."
    )
    const asked = media.mics().length
    third.querySelector('.call-comments__mic').click()
    await app.settle(5)
    t.is(media.mics().length, asked + 1, 'a refused microphone can be asked again')
    comments.closeComments()
    document.getElementById('toasts').replaceChildren()
    media.mics().at(-1).fail('NotAllowedError')
    await app.settle(5)
    t.is(toast(), '', 'a refusal after the replay closed says nothing')

    const fourth = comments.commentsView(
      ROOM,
      'call-1',
      {},
      { comments: [] },
      { render() {}, openTranscript() {} }
    )
    fourth.querySelector('.call-comments__mic').click()
    await app.settle(5)
    media.mics().at(-1).fail('SecurityError')
    await app.settle(5)
    t.is(
      toast(),
      "Capy can't use the microphone. It's turned off on this Mac by its administrator or by Screen Time.",
      'a managed Mac says so'
    )
    comments.closeComments()
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)
