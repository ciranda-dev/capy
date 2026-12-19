const test = require('brittle')
const fs = require('fs')
const path = require('path')

// The microphone picked in Capy is the one that opens (renderer/js/media/devices.js). It used to
// be asked for as `ideal`, which Electron 40's Chromium took as a hint and ignored: a picked
// MacBook Pro Microphone, or a virtual one, opened as the system's default (measured 2026-10-29).
// Now it is asked for exactly, and only a microphone that went away gives way to the default.
// The renderer is plain ES modules, so the file is read and evaluated here with its imports
// handed in, as test/renderer-resilience.js does.
const ROOT = path.join(__dirname, '..', 'renderer', 'js')

function load(scope) {
  let source = fs.readFileSync(path.join(ROOT, 'media/devices.js'), 'utf8')
  source = source.replace(/^import[\s\S]*?from\s+'[^']+'\s*$/gm, '').replace(/^export /gm, '')
  const names = ['audioConstraints', 'openMicStream', 'openCameraStream']
  const keys = Object.keys(scope)
  return new Function(...keys, source + '\nreturn { ' + names.join(', ') + ' }')(
    ...keys.map((key) => scope[key])
  )
}

function devicesWith({ micId = '', cameraId = '', getUserMedia }) {
  const store = { micId, cameraId }
  const asked = []
  const mod = load({
    settings: { get: (key) => store[key], set: (key, value) => (store[key] = value) },
    t: (text) => text,
    liveWords: (fn) => fn(),
    navigator: {
      mediaDevices: {
        // Rejects as the browser's does: a throw comes back as a rejected promise
        getUserMedia: (constraints) => {
          asked.push(JSON.parse(JSON.stringify(constraints)))
          try {
            return Promise.resolve(getUserMedia(constraints))
          } catch (err) {
            return Promise.reject(err)
          }
        },
        enumerateDevices: () => Promise.resolve([])
      }
    }
  })
  return { ...mod, asked }
}

function failure(name) {
  const err = new Error(name)
  err.name = name
  return err
}

const stream = { getVideoTracks: () => [], getAudioTracks: () => [] }

test('the picked microphone is asked for exactly, never as ideal', (t) => {
  const { audioConstraints } = devicesWith({ micId: 'mac-mic', getUserMedia: () => stream })
  t.alike(audioConstraints().deviceId, { exact: 'mac-mic' })
  t.is(audioConstraints(false).deviceId, undefined, 'the default is asked for with no device')
  const none = devicesWith({ getUserMedia: () => stream })
  t.is(none.audioConstraints().deviceId, undefined, 'nothing picked: the system default')
})

test('openMicStream opens the picked microphone', async (t) => {
  const { openMicStream, asked } = devicesWith({ micId: 'mac-mic', getUserMedia: () => stream })
  t.is(await openMicStream(), stream)
  t.is(asked.length, 1)
  t.alike(asked[0].audio.deviceId, { exact: 'mac-mic' })
})

test('a picked microphone that went away gives way to the system default', async (t) => {
  for (const name of ['OverconstrainedError', 'NotFoundError']) {
    const { openMicStream, asked } = devicesWith({
      micId: 'unplugged',
      getUserMedia: (c) => {
        if (c.audio.deviceId) throw failure(name)
        return stream
      }
    })
    t.is(await openMicStream(), stream, name + ': the default opened')
    t.is(asked.length, 2)
    t.is(asked[1].audio.deviceId, undefined)
  }
})

test('a refusal that is not a missing device is not hidden', async (t) => {
  const { openMicStream, asked } = devicesWith({
    micId: 'mac-mic',
    getUserMedia: () => {
      throw failure('NotAllowedError')
    }
  })
  await t.exception(openMicStream(), /NotAllowedError/)
  t.is(asked.length, 1, 'permission denied: no second try')
})

test('a camera with audio keeps the picked microphone, and its fallback', async (t) => {
  const { openCameraStream, asked } = devicesWith({
    micId: 'unplugged',
    cameraId: 'cam',
    getUserMedia: (c) => {
      if (c.audio && c.audio.deviceId) throw failure('OverconstrainedError')
      return stream
    }
  })
  t.is(await openCameraStream({ audio: true }), stream)
  t.alike(asked[0].audio.deviceId, { exact: 'unplugged' }, 'the picked mic first')
  t.is(asked[1].audio.deviceId, undefined, 'then the default mic')
  t.alike(asked[1].video.deviceId, { exact: 'cam' }, 'with the picked camera all along')
})
