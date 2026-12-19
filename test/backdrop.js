const test = require('brittle')
const fs = require('fs')
const path = require('path')

// the background effect in calls. @ciranda/backdrop is vendored into the window
// (renderer/vendor/backdrop, scripts/vendor-backdrop.js, copied from the npm package package.json
// depends on) and media/backdrop.js puts it on the camera a call opens: Off leaves the camera's
// stream untouched; an effect gives a stream whose only video track is the effect's, and fails
// closed (no camera) where it can't run

const ROOT = path.join(__dirname, '..')
const RENDERER = path.join(ROOT, 'renderer', 'js')

test('the vendored module is exactly what its manifest records', (t) => {
  const { check } = require('../scripts/vendor-backdrop.js')
  const { manifest, problems } = check()
  t.alike(problems, [], 'no file changed, missing or unlisted')
  t.is(manifest.name, '@ciranda/backdrop')
  t.is(manifest.license, 'Apache-2.0')
  t.ok(manifest.files['models/selfie_segmentation_landscape.tflite'], 'with its model')
  t.absent(manifest.files['README.md'], 'and no docs')
  // the npm package, at the exact version package.json depends on, from the lock's tarball
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'))
  t.ok(/^\d+\.\d+\.\d+$/.test(pkg.dependencies['@ciranda/backdrop']), 'an exact version')
  t.is(manifest.version, pkg.dependencies['@ciranda/backdrop'])
  t.is(manifest.integrity, lock.packages['node_modules/@ciranda/backdrop'].integrity)
  const fixed = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/notices/fixed.json'), 'utf8'))
  t.is(
    fixed.included.find((entry) => entry.vendored === 'renderer/vendor/backdrop').npm,
    '@ciranda/backdrop',
    'the notices list it as the npm package, from this copy'
  )
  const model = fixed.included.find((entry) => entry.file?.endsWith('.tflite'))
  t.is(
    model.sha256,
    require('crypto')
      .createHash('sha256')
      .update(fs.readFileSync(path.join(ROOT, model.file)))
      .digest('hex'),
    'the notices name the model that ships'
  )
})

test('the window still runs no WebAssembly and evaluates no code', (t) => {
  const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8')
  const csp = html.match(/Content-Security-Policy"\s+content="([^"]+)"/)[1]
  t.ok(/script-src 'self';/.test(csp))
  t.absent(csp.includes('unsafe-eval'), "no 'unsafe-eval', no 'wasm-unsafe-eval'")
  t.ok(html.includes('css/backdrop.css'))
  const vendored = path.join(ROOT, 'renderer/vendor/backdrop')
  for (const name of fs.readdirSync(vendored, { recursive: true })) {
    t.absent(String(name).endsWith('.wasm'), 'no WebAssembly in the module: ' + name)
  }
})

// media/backdrop.js with its imports stood in for
const plain = (file) =>
  fs
    .readFileSync(path.join(RENDERER, file), 'utf8')
    .replace(/^import[\s\S]*?from\s+'[^']+'\n/gm, '')
    .replace(/^export /gm, '')
    .replace(/import\.meta\.url/g, "'file:///app/renderer/js/media/backdrop.js'")

function load({ engine, stored = undefined } = {}) {
  const values = { background: stored }
  const listeners = []
  const settings = {
    get: (key) => values[key],
    set: (key, value) => {
      values[key] = value
      for (const fn of listeners) fn(value)
    },
    onChange: (key, fn) => {
      listeners.push(fn)
      return () => {}
    }
  }
  const sources = new Map()
  const deps = {
    settings,
    bus: { send: () => {}, once: () => new Promise(() => {}) },
    t: (text, values) => text.replace(/\{(\w+)\}/g, (all, key) => values?.[key] ?? all),
    liveWords: (fn) => fn(),
    report: () => {},
    setSourceOf: (stream, track) => sources.set(stream, track),
    createBackdrop: () => engine(),
    unsupportedReason: () => null
  }
  class MediaStream {
    constructor(tracks = []) {
      this.tracks = [...tracks]
    }

    getVideoTracks() {
      return this.tracks.filter((track) => track.kind === 'video')
    }

    getAudioTracks() {
      return this.tracks.filter((track) => track.kind === 'audio')
    }

    getTracks() {
      return this.tracks
    }

    addTrack(track) {
      this.tracks.push(track)
    }
  }
  const names = Object.keys(deps)
  const window = { MediaStream, createImageBitmap: () => Promise.reject(new Error('no pictures')) }
  // eslint-disable-next-line no-new-func
  const api = new Function(
    ...names,
    'window',
    plain('media/backdrop.js') +
      '\nreturn { current, modeOf, save, withBackground, retune, statusOf, onStatus, effectOf, BackgroundUnavailable, verdictOf, systemBlur }'
  )(...names.map((name) => deps[name]), window)
  return { api, settings, sources, MediaStream }
}

function fakeEngine(log, { verdict = { ok: true, p50: 4, p95: 6, frames: 48 } } = {}) {
  return () =>
    Promise.resolve({
      attach(track, options) {
        log.push(['attach', track.id, options.mode, options.stopSource])
        const listeners = { state: [], stats: [] }
        const effect = {
          track: { kind: 'video', id: 'processed' },
          source: track,
          on: (name, fn) => listeners[name].push(fn),
          set: (next) => Promise.resolve(log.push(['set', next.mode])),
          check: () => Promise.resolve(verdict),
          stats: () => ({ p50: 4, p95: 6, level: 0, dropped: 0 }),
          emit: (name, value) => {
            for (const fn of listeners[name]) fn(value)
          }
        }
        log.push(effect)
        return effect
      }
    })
}

const camera = (MediaStream) =>
  new MediaStream([
    { kind: 'video', id: 'camera', readyState: 'live' },
    { kind: 'audio', id: 'mic' }
  ])

test('the setting: what an older or a broken value says becomes Off or the defaults', (t) => {
  const { api, settings } = load()
  t.alike(api.current(), { mode: 'off', strength: 'light', image: 'mist' })
  t.is(api.modeOf(), 'off')
  settings.set('background', { mode: 'blur', strength: 'strong', image: '../etc' })
  t.alike(api.current(), { mode: 'blur', strength: 'strong', image: 'mist' })
  t.is(api.modeOf(), 'strong')
  settings.set('background', { mode: 'image', image: 'own:abcdef0123456789' })
  t.is(api.modeOf(), 'image')
  t.is(api.current().image, 'own:abcdef0123456789')
  settings.set('background', { mode: 'sepia', strength: 9 })
  t.alike(api.current(), { mode: 'off', strength: 'light', image: 'mist' })
  settings.set('background', 'blur')
  t.is(api.modeOf(), 'off')
})

test('Off: the camera’s own stream, untouched, and no engine loaded', async (t) => {
  const log = []
  const { api, MediaStream } = load({ engine: fakeEngine(log) })
  const stream = camera(MediaStream)
  t.is(await api.withBackground(stream), stream)
  t.alike(log, [])
})

test('an effect: a stream whose only video track is the effect’s, the camera its source', async (t) => {
  const log = []
  const { api, settings, sources, MediaStream } = load({ engine: fakeEngine(log) })
  settings.set('background', { mode: 'blur', strength: 'light' })
  const stream = camera(MediaStream)
  const out = await api.withBackground(stream)
  t.not(out, stream)
  t.alike(
    out.getVideoTracks().map((track) => track.id),
    ['processed'],
    'never the camera’s own track'
  )
  t.alike(
    out.getAudioTracks().map((track) => track.id),
    ['mic']
  )
  t.is(sources.get(out).id, 'camera', 'the pickers still read the camera')
  t.alike(log[0], ['attach', 'camera', 'light', true], 'the camera goes with the effect')
  t.is(api.statusOf(out).status, 'loading', 'getting ready: nothing goes out yet')
  const effect = log[1]
  const seen = []
  api.onStatus((stream, status) => seen.push(status.status))
  effect.emit('state', { state: 'running' })
  t.is(api.statusOf(out).status, 'checking', 'the first 2 s are measured')
  await new Promise((resolve) => setImmediate(resolve))
  t.is(api.statusOf(out).status, 'on')
  t.alike(api.verdictOf('blur'), { ok: true, p95: 6 })
  effect.emit('stats', { level: 2 })
  t.is(api.statusOf(out).status, 'lower', 'drawn rougher: the chip says so')
  effect.emit('stats', { level: 0 })
  t.is(api.statusOf(out).status, 'on')
  effect.emit('state', { state: 'failed', reason: 'slow' })
  t.alike(api.statusOf(out), { status: 'failed', ms: null, reason: 'slow' })
  t.alike(seen, ['checking', 'on', 'lower', 'on', 'failed'])
  effect.emit('state', { state: 'ended' })
  t.is(api.statusOf(out), null)
})

test('too slow on its first check: said with the p95 measured', async (t) => {
  const log = []
  const { api, settings, MediaStream } = load({
    engine: fakeEngine(log, { verdict: { ok: false, p50: 60, p95: 71.6, frames: 20 } })
  })
  settings.set('background', { mode: 'image', image: 'dusk' })
  // no picture can be fetched here: the module draws a strong blur meanwhile, never the room
  globalThis.fetch = () => Promise.resolve({ ok: false, status: 404 })
  t.teardown(() => delete globalThis.fetch)
  const out = await api.withBackground(camera(MediaStream))
  log[1].emit('state', { state: 'running' })
  await new Promise((resolve) => setImmediate(resolve))
  t.alike(api.statusOf(out), { status: 'slow', ms: 72, reason: null })
})

test('fail closed: an effect picked that can’t run here opens no camera', async (t) => {
  const { api, settings, MediaStream } = load({
    engine: () => Promise.reject(new Error('no-webgl2'))
  })
  settings.set('background', { mode: 'blur', strength: 'strong' })
  await t.exception(api.withBackground(camera(MediaStream)), /not available/)
})

test('a new pick: live on a stream with an effect, a new open otherwise', async (t) => {
  const log = []
  const { api, settings, MediaStream } = load({ engine: fakeEngine(log) })
  const raw = camera(MediaStream)
  t.ok(await api.retune(raw), 'Off on a raw stream: nothing to do')
  settings.set('background', { mode: 'blur', strength: 'light' })
  t.absent(await api.retune(raw), 'an effect on a raw stream: the camera opens again')
  const out = await api.withBackground(camera(MediaStream))
  settings.set('background', { mode: 'blur', strength: 'strong' })
  t.ok(await api.retune(out))
  settings.set('background', { mode: 'off' })
  t.ok(await api.retune(out), 'Off: the effect passes the camera on, as the person asked')
  t.alike(
    log.filter((entry) => Array.isArray(entry) && entry[0] === 'set'),
    [
      ['set', 'strong'],
      ['set', 'off']
    ]
  )
})

test('Windows already blurring the camera: Capy adds nothing (spec §5)', async (t) => {
  const log = []
  const { api, settings, MediaStream } = load({ engine: fakeEngine(log) })
  settings.set('background', { mode: 'blur', strength: 'light' })
  const blurred = new MediaStream([
    {
      kind: 'video',
      id: 'camera',
      readyState: 'live',
      getSettings: () => ({ backgroundBlur: true })
    }
  ])
  const platform = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', {
    value: { platform: 'Win32' },
    configurable: true
  })
  t.teardown(() => {
    if (platform) Object.defineProperty(globalThis, 'navigator', platform)
    else delete globalThis.navigator
  })
  t.ok(api.systemBlur(blurred))
  t.is(await api.withBackground(blurred), blurred, 'the camera as Windows blurs it')
  t.alike(log, [])
  Object.defineProperty(globalThis, 'navigator', {
    value: { platform: 'MacIntel' },
    configurable: true
  })
  t.absent(api.systemBlur(blurred), 'only Windows')
})
