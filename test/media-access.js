const test = require('brittle')
const { init } = require('../electron/media')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const MIC = { kind: 'microphone', restricted: false }
const CAMERA = { kind: 'camera', restricted: false }

function setup({ platform = 'darwin', status = {}, answers = {}, broken = false } = {}) {
  const handlers = new Map()
  const asked = []
  const electron = {
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    systemPreferences: {
      getMediaAccessStatus: (kind) => {
        if (status[kind] === 'broken') throw new Error('no status')
        return status[kind] || 'not-determined'
      },
      askForMediaAccess: (kind) => {
        asked.push(kind)
        if (broken) return Promise.reject(new Error('no access to ask'))
        return Promise.resolve(answers[kind] !== false)
      }
    }
  }
  const app = { sender: 'app' }
  init({ electron, fromApp: (evt) => evt === app, platform })
  const access = (kinds, from = app) => handlers.get('media:access')(from, kinds)
  return { access, asked, handlers, app }
}

test('a Mac asks for the microphone, then the camera, before they open', async (t) => {
  const { access, asked } = setup()
  t.is(await access(['camera', 'microphone']), null)
  t.alike(asked, ['microphone', 'camera'])
})

test('a refusal names the device refused', async (t) => {
  const mic = setup({ answers: { microphone: false } })
  t.alike(await mic.access(['camera', 'microphone']), MIC)
  t.alike(mic.asked, ['microphone'], 'a refused microphone asks no camera')

  const camera = setup({ answers: { camera: false } })
  t.alike(await camera.access(['camera', 'microphone']), CAMERA)
  t.alike(camera.asked, ['microphone', 'camera'])
  t.is(await camera.access(['microphone']), null, 'the microphone alone is still allowed')
})

test('a device refused before answers at once, with no prompt for the other', async (t) => {
  const camera = setup({ status: { camera: 'denied' } })
  t.alike(await camera.access(['camera', 'microphone']), CAMERA)
  t.alike(camera.asked, [], 'no microphone prompt for a video that cannot start')

  const mic = setup({ status: { microphone: 'denied', camera: 'denied' } })
  t.alike(await mic.access(['camera', 'microphone']), MIC, 'the microphone is said first')
})

test('a device a managed Mac turns off says so', async (t) => {
  const { access, asked } = setup({ status: { microphone: 'restricted' } })
  t.alike(await access(['microphone']), { kind: 'microphone', restricted: true })
  t.alike(asked, [])
})

test('only what is not yet given is asked', async (t) => {
  const both = setup({ status: { microphone: 'granted', camera: 'granted' } })
  t.is(await both.access(['camera', 'microphone']), null)
  t.alike(both.asked, [])

  const one = setup({ status: { microphone: 'granted' } })
  t.is(await one.access(['camera', 'microphone']), null)
  t.alike(one.asked, ['camera'])
})

test('one prompt at a time, the microphone first, however the asks come', async (t) => {
  const handlers = new Map()
  const asked = []
  const answers = []
  const electron = {
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    systemPreferences: {
      getMediaAccessStatus: () => 'not-determined',
      askForMediaAccess: (kind) => {
        asked.push(kind)
        return new Promise((resolve) => answers.push(resolve))
      }
    }
  }
  const app = { sender: 'app' }
  init({ electron, fromApp: (evt) => evt === app, platform: 'darwin' })
  const access = (kinds) => handlers.get('media:access')(app, kinds)
  const mic = access(['microphone'])
  const camera = access(['camera'])
  await new Promise((resolve) => setImmediate(resolve))
  t.alike(asked, ['microphone'], 'the camera waits for the microphone’s answer')
  answers.shift()(true)
  t.is(await mic, null)
  await new Promise((resolve) => setImmediate(resolve))
  t.alike(asked, ['microphone', 'camera'])
  answers.shift()(true)
  t.is(await camera, null)
})

test('what is already decided answers while a prompt is open', async (t) => {
  const handlers = new Map()
  let status = 'not-determined'
  const electron = {
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    systemPreferences: {
      getMediaAccessStatus: (kind) => (kind === 'camera' ? status : 'not-determined'),
      askForMediaAccess: () => new Promise(() => {})
    }
  }
  const app = { sender: 'app' }
  init({ electron, fromApp: (evt) => evt === app, platform: 'darwin' })
  const access = (kinds) => handlers.get('media:access')(app, kinds)
  access(['microphone'])
  status = 'granted'
  t.is(await access(['camera']), null, 'a granted camera waits for no prompt')
  status = 'denied'
  t.alike(await access(['camera']), CAMERA, 'nor does a refused one')
})

test('a check that fails is not taken for a refusal', async (t) => {
  const { access } = setup({ broken: true })
  await t.exception(access(['microphone']), /no access to ask/)
  const after = setup({ broken: true, status: { camera: 'denied' } })
  await after.access(['microphone']).catch(() => {})
  t.alike(await after.access(['camera']), CAMERA, 'and the next check still answers')
  const status = setup({ status: { microphone: 'broken' } })
  await t.exception(status.access(['microphone']), /no status/, 'nor a status that cannot be read')
})

test('only a Mac asks, only the app, and only for a microphone or a camera', async (t) => {
  for (const platform of ['win32', 'linux']) {
    const { access, asked } = setup({ platform, answers: { microphone: false } })
    t.is(await access(['microphone']), null, platform + ': getUserMedia reports a refusal itself')
    t.alike(asked, [])
  }
  const { access, asked } = setup({ answers: { microphone: false } })
  t.is(await access(['microphone'], { sender: 'another page' }), null)
  t.is(await access('microphone'), null, 'a list of kinds only')
  t.is(await access(['screen']), null)
  t.alike(asked, [])
})

test(
  'the window asks through the channel the main process answers',
  { skip: isBare },
  async (t) => {
    const Module = require('module')
    const { handlers, app, asked } = setup({ answers: { camera: false } })
    let bridge = null
    const electron = {
      contextBridge: { exposeInMainWorld: (name, api) => (bridge = api) },
      ipcRenderer: {
        invoke: (channel, ...args) => handlers.get(channel)(app, ...args)
      },
      webUtils: {}
    }
    const at = require.resolve('electron')
    const stub = new Module(at)
    stub.exports = electron
    stub.loaded = true
    const before = require.cache[at]
    require.cache[at] = stub
    const file = require.resolve('../electron/preload')
    delete require.cache[file]
    t.teardown(() => {
      delete require.cache[file]
      if (before) require.cache[at] = before
      else delete require.cache[at]
    })
    require(file)
    t.is(await bridge.mediaAccess(['microphone']), null)
    t.alike(await bridge.mediaAccess(['camera']), CAMERA)
    t.alike(asked, ['microphone', 'camera'])
  }
)
