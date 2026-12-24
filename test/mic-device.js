const test = require('brittle')
const fs = require('fs')
const path = require('path')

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

function devicesWith({ micId = '', cameraId = '', getUserMedia, refused = {}, bridge = 'ok' }) {
  const store = { micId, cameraId }
  const asked = []
  const access = []
  const logged = []
  const mediaAccess = (kinds) => {
    access.push([...kinds].sort())
    if (bridge === 'broken') {
      return Promise.reject(new Error('No handler registered for media:access'))
    }
    const kind = ['microphone', 'camera'].find((one) => kinds.includes(one) && refused[one])
    return Promise.resolve(kind ? { kind, restricted: refused[kind] === 'restricted' } : null)
  }
  const mod = load({
    window: {
      bridge: bridge === 'none' ? undefined : bridge === 'old' ? {} : { mediaAccess }
    },
    report: (err) => logged.push(err.message),
    settings: { get: (key) => store[key], set: (key, value) => (store[key] = value) },
    t: (text) => text,
    liveWords: (fn) => fn(),
    DOMException: class extends Error {
      constructor(message, name) {
        super(message)
        this.name = name
      }
    },
    navigator: {
      mediaDevices: {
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
  return { ...mod, asked, access, logged }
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

async function refusal(promise) {
  try {
    await promise
  } catch (err) {
    return { name: err.name, device: err.device, message: err.message }
  }
  return null
}

test('a microphone the system refuses is denied before capture starts', async (t) => {
  const { openMicStream, access, asked } = devicesWith({
    refused: { microphone: 'denied' },
    getUserMedia: () => stream
  })
  const err = await refusal(openMicStream())
  t.is(err?.name, 'NotAllowedError')
  t.is(err?.device, 'microphone', 'it names the device refused')
  t.not(err?.message, 'Permission denied', 'and reads apart from a refusal of the page')
  t.alike(access, [['microphone']])
  t.is(asked.length, 0, 'no capture that would only hear silence')
})

test('a video message names the device refused, with no capture', async (t) => {
  const mic = devicesWith({ refused: { microphone: 'denied' }, getUserMedia: () => stream })
  t.is((await refusal(mic.openCameraStream({ audio: true })))?.device, 'microphone')
  t.alike(mic.access, [['camera', 'microphone']])
  t.is(await mic.openCameraStream(), stream, 'the camera alone still opens')

  const camera = devicesWith({ refused: { camera: 'denied' }, getUserMedia: () => stream })
  const err = await refusal(camera.openCameraStream())
  t.is(err?.name, 'NotAllowedError')
  t.is(err?.device, 'camera')
  t.is(camera.asked.length, 0)
})

test('a device a managed Mac turns off is its own refusal', async (t) => {
  const { openMicStream, asked } = devicesWith({
    refused: { microphone: 'restricted' },
    getUserMedia: () => stream
  })
  const err = await refusal(openMicStream())
  t.is(err?.name, 'SecurityError')
  t.is(err?.device, 'microphone')
  t.is(asked.length, 0)
})

test('a system check that fails leaves the answer to capture itself', async (t) => {
  const broken = devicesWith({ bridge: 'broken', getUserMedia: () => stream })
  t.is(await broken.openMicStream(), stream)
  t.is(broken.asked.length, 1)
  t.alike(broken.logged, ['No handler registered for media:access'], 'and reports why')
  for (const bridge of ['none', 'old']) {
    const page = devicesWith({ bridge, getUserMedia: () => stream })
    t.is(await page.openCameraStream(), stream, bridge + ': a page with no check captures')
  }
})

test('what a managed Mac says reads in every language', (t) => {
  const texts = [
    "Capy can't use the microphone. It's turned off on this Mac by its administrator or by Screen Time.",
    "Capy can't use the camera. It's turned off on this Mac by its administrator or by Screen Time."
  ]
  for (const lang of ['es', 'pt-BR', 'ar']) {
    const source = fs.readFileSync(path.join(ROOT, 'i18n', lang + '.js'), 'utf8')
    const words = new Function(source.replace('export default', 'return'))() // eslint-disable-line no-new-func
    for (const text of texts) t.ok(words[text], lang + ': ' + text)
  }
})
