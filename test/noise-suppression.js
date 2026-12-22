const test = require('brittle')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ROOT = path.join(__dirname, '..')
const VENDORED = 'renderer/vendor/deepfilternet'

const sha256 = (file) =>
  crypto
    .createHash('sha256')
    .update(fs.readFileSync(path.join(ROOT, file)))
    .digest('hex')

test('the vendored DeepFilterNet3 is the npm package’s, and the notices name what ships', (t) => {
  const { check } = require('../scripts/vendor.js')
  const { manifest, problems } = check('deepfilternet')
  t.alike(problems, [], 'no file changed, missing or unlisted')
  t.is(manifest.name, '@workadventure/noise-suppression')
  t.is(manifest.license, 'MIT')
  t.alike(Object.keys(manifest.files).sort(), [
    'LICENSE',
    'dist/assets/deepfilternet-worklet-processor.js',
    'dist/assets/deepfilternet/DeepFilterNet3_onnx.tar.gz',
    'dist/assets/deepfilternet/df_bg.wasm',
    'dist/deepfilternet.js'
  ])
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'))
  const version = pkg.devDependencies['@workadventure/noise-suppression']
  t.ok(version.startsWith('^'), 'a caret range')
  t.absent(
    pkg.dependencies['@workadventure/noise-suppression'],
    'a devDependency: the app ships the copy'
  )
  t.is(manifest.version, lock.packages['node_modules/@workadventure/noise-suppression'].version)
  t.is(manifest.integrity, lock.packages['node_modules/@workadventure/noise-suppression'].integrity)
  const fixed = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/notices/fixed.json'), 'utf8'))
  t.is(fixed.included.find((entry) => entry.vendored === VENDORED).npm, manifest.name)
  for (const name of ['df_bg.wasm', 'DeepFilterNet3_onnx.tar.gz']) {
    const file = VENDORED + '/dist/assets/deepfilternet/' + name
    t.is(fixed.included.find((entry) => entry.file === file)?.sha256, sha256(file), name)
  }
})

test('the only WebAssembly in the window is the noise suppression’s', (t) => {
  const found = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = dir + '/' + entry.name
      if (entry.isDirectory()) walk(rel)
      else if (rel.endsWith('.wasm')) found.push(rel)
    }
  }
  walk('renderer')
  t.alike(found, [VENDORED + '/dist/assets/deepfilternet/df_bg.wasm'])
})

function load({ stored, created = () => ({}) }) {
  const source = fs
    .readFileSync(path.join(ROOT, 'renderer/js/media/denoise.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+'[^']+'\n/gm, '')
    .replace(/^export /gm, '')
  const asked = []
  const settings = { get: (key) => (key === 'noiseSuppression' ? stored : undefined) }
  const createDeepFilterNetAudioWorklet = (context, options) => {
    asked.push(options)
    return Promise.resolve().then(() => created(options))
  }
  const console = { error: () => {} }
  // eslint-disable-next-line no-new-func
  const api = new Function(
    'settings',
    'createDeepFilterNetAudioWorklet',
    'console',
    source + '\nreturn { denoising, connectDenoised }'
  )(settings, createDeepFilterNetAudioWorklet, console)
  return { ...api, asked }
}

function node(name, wires) {
  return {
    name,
    connect(to) {
      wires.push(name + '>' + to.name)
      return to
    },
    disconnect() {
      wires.push(name + ' off')
    }
  }
}

function worklet(wires, ready = new Promise(() => {})) {
  const listeners = {}
  const made = { node: node('denoiser', wires), ready, disposed: 0, listeners }
  made.node.port = { addEventListener: (type, fn) => (listeners['port:' + type] = fn) }
  made.node.addEventListener = (type, fn) => (listeners[type] = fn)
  made.dispose = () => {
    made.disposed++
    made.node.disconnect()
  }
  return made
}

test('on by default: the microphone goes through DeepFilterNet3 before the capture', async (t) => {
  const wires = []
  const made = worklet(wires)
  const { denoising, connectDenoised, asked } = load({ stored: undefined, created: () => made })
  t.ok(denoising())
  await connectDenoised({}, node('mic', wires), node('capture', wires))
  t.alike(wires, ['mic>denoiser', 'denoiser>capture'])
  t.is(asked[0].pauseGateLookaheadFrames, 1, 'the shorter gate lookahead')
})

test('off: the microphone goes to the capture as it is, and nothing is loaded', async (t) => {
  const wires = []
  const { denoising, connectDenoised, asked } = load({ stored: false })
  t.absent(denoising())
  await connectDenoised({}, node('mic', wires), node('capture', wires))
  t.alike(wires, ['mic>capture'])
  t.is(asked.length, 0)
})

test('a computer that can’t keep up gets its microphone back as it is, once, and is told', async (t) => {
  const wires = []
  const made = worklet(wires)
  const { connectDenoised, asked } = load({ stored: true, created: () => made })
  let slow = 0
  await connectDenoised({}, node('mic', wires), node('capture', wires), { onSlow: () => slow++ })
  asked[0].onOverload(0.9)
  asked[0].onOverload(0.95)
  t.alike(wires, ['mic>denoiser', 'denoiser>capture', 'mic off', 'denoiser off', 'mic>capture'])
  t.is(made.disposed, 1)
  t.is(slow, 1, 'told once')
})

test('a worklet that fails in the call gives the microphone back as it is', async (t) => {
  const wires = []
  const made = worklet(wires)
  const { connectDenoised } = load({ stored: true, created: () => made })
  await connectDenoised({}, node('mic', wires), node('capture', wires))
  made.listeners['port:message']({ data: { type: 'load-report' } })
  t.alike(wires, ['mic>denoiser', 'denoiser>capture'], 'other messages change nothing')
  made.listeners['port:message']({ data: { type: 'error', message: 'unreachable' } })
  made.listeners.processorerror()
  t.alike(wires, ['mic>denoiser', 'denoiser>capture', 'mic off', 'denoiser off', 'mic>capture'])
  t.is(made.disposed, 1, 'once')
})

test('a model that fails to load or start never leaves the call silent', async (t) => {
  const wires = []
  const failing = load({
    stored: true,
    created: () => {
      throw new Error('no wasm')
    }
  })
  await failing.connectDenoised({}, node('mic', wires), node('capture', wires))
  t.alike(wires, ['mic>capture'], 'not created: straight through')

  const later = []
  let fail
  const made = worklet(later, new Promise((resolve, reject) => (fail = reject)))
  const starting = load({ stored: true, created: () => made })
  await starting.connectDenoised({}, node('mic', later), node('capture', later))
  fail(new Error('timed out'))
  await new Promise((resolve) => setImmediate(resolve))
  t.alike(later, ['mic>denoiser', 'denoiser>capture', 'mic off', 'denoiser off', 'mic>capture'])
})
