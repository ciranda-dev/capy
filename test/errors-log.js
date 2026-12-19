const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/errors.js: every error the window keeps says the version of the app it happened in,
// and after an update the log starts over, so an old error never heads the next report. The
// renderer's module is an ES module, so it is read and evaluated here (as test/bus.js does) with a
// stand-in window, localStorage and bus

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'errors.js')
const SOURCE = fs.readFileSync(FILE, 'utf8')
const BODY = SOURCE.replace(/^import [^]*? from .*$/gm, '').replace(/^export /gm, '')

function load(version, saved) {
  const store = new Map()
  if (saved) store.set('capy:errors', JSON.stringify(saved))
  const localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value)
  }
  const document = { documentElement: { classList: { contains: () => false } } }
  const window = { bridge: { pkg: () => ({ version }) } }
  const errors = new Function(
    'window',
    'localStorage',
    'document',
    'bus',
    'TextDecoder',
    BODY + '\nreturn { capture, list, clear }'
  )(window, localStorage, document, {}, class {})
  return { errors, store }
}

test('should tag each error with the version of the app it happened in', (t) => {
  const { errors, store } = load('1.0.10')
  errors.capture({ source: 'window', message: 'boom', at: 5 })
  const [entry] = errors.list()
  t.is(entry.app, '1.0.10')
  t.is(entry.at, 5)
  t.is(JSON.parse(store.get('capy:errors'))[0].app, '1.0.10', 'kept with it')
})

test('should drop the errors of another version when the window opens', (t) => {
  const { errors } = load('1.0.10', [
    { source: 'window', at: 1, app: '1.0.9', message: 'FLAT is not defined' },
    { source: 'window', at: 2, message: 'from before entries said their version' },
    null,
    { source: 'worker', at: 3, app: '1.0.10', message: 'this version' }
  ])
  t.alike(
    errors.list().map((entry) => entry.message),
    ['this version']
  )

  const kept = load(
    '1.0.10',
    Array.from({ length: 40 }, (v, i) => ({ at: i, app: '1.0.10' }))
  )
  t.is(kept.errors.list().length, 30, 'still the newest 30')
  t.is(kept.errors.list()[0].at, 10)
})

test('should start with nothing when the saved log is not one', (t) => {
  t.alike(load('1.0.10', { not: 'a list' }).errors.list(), [])
  const broken = load('1.0.10')
  broken.store.set('capy:errors', '{nope')
  t.alike(broken.errors.list(), [])
})
