const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

const fs = isBare ? null : require('fs')
const path = isBare ? null : require('path')

function load(t) {
  const os = require('os')
  const Module = require('module')
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-chain-'))
  const power = {}
  const electron = {
    app: { getPath: () => userData, isPackaged: true },
    ipcMain: { on() {}, handle() {} },
    powerMonitor: { on: (name, fn) => (power[name] = fn), getSystemIdleTime: () => 0 },
    session: {}
  }
  const at = require.resolve('electron')
  const stub = new Module(at)
  stub.exports = electron
  stub.loaded = true
  const before = require.cache[at]
  require.cache[at] = stub
  const file = require.resolve('../electron/autoupdate')
  delete require.cache[file]
  const auto = require(file)
  t.teardown(() => {
    auto.close()
    delete require.cache[file]
    if (before) require.cache[at] = before
    else delete require.cache[at]
    fs.rmSync(userData, { recursive: true, force: true })
  })
  return { auto, userData, power }
}

function windowOf() {
  const sent = []
  return {
    sent,
    win: {
      isDestroyed: () => false,
      isVisible: () => true,
      isMinimized: () => false,
      webContents: { send: (channel, message) => sent.push({ channel, ...message }) }
    }
  }
}

const READY = {
  type: 'update-status',
  state: 'ready',
  next: '1.0.17',
  staged: true,
  place: { kind: 'app', writable: true },
  held: null,
  error: null
}
const frame = (status) => Buffer.from(JSON.stringify(status))
const applies = (sent) => sent.filter((one) => one.type === 'auto-update-apply')

test(
  'a chain that is ready is applied at once, once, by the window’s Restart now',
  { skip: isBare },
  (t) => {
    const { auto, userData } = load(t)
    const { win, sent } = windowOf()
    let closing = false
    auto.init({
      getWindow: () => win,
      isProtecting: () => false,
      closing: () => closing,
      apply: () => Promise.resolve({ ok: true }),
      afterUpdate: () => {},
      platform: 'darwin'
    })
    auto.onWorkerData(frame(READY))
    t.alike(applies(sent), [], 'a plain update: no apply now')
    auto.onWorkerData(frame({ ...READY, state: 'updating', chain: { state: 'downloading' } }))
    t.alike(applies(sent), [])
    auto.onWorkerData(frame({ ...READY, chain: { state: 'ready', version: '1.0.17' } }))
    t.is(applies(sent).length, 1, 'no countdown, no click')
    auto.onWorkerData(frame({ ...READY, chain: { state: 'ready', version: '1.0.17' } }))
    t.is(applies(sent).length, 1, 'once per launch')
    t.absent(
      fs.existsSync(path.join(userData, 'capy-auto-updated.json')),
      'not "updated while you were away": the person was on its splash'
    )
    closing = true
  }
)

test(
  'a chain is never applied on Windows, while quitting, or under the e2e’s own status',
  { skip: isBare },
  (t) => {
    for (const [platform, quitting] of [
      ['win32', false],
      ['darwin', true]
    ]) {
      const { auto } = load(t)
      const { win, sent } = windowOf()
      auto.init({
        getWindow: () => win,
        isProtecting: () => false,
        closing: () => quitting,
        apply: () => Promise.resolve({ ok: true }),
        afterUpdate: () => {},
        platform
      })
      auto.onWorkerData(frame({ ...READY, chain: { state: 'ready', version: '1.0.17' } }))
      t.alike(applies(sent), [], platform + (quitting ? ', quitting' : ''))
    }
    const { auto } = load(t)
    const { win, sent } = windowOf()
    auto.init({
      getWindow: () => win,
      isProtecting: () => false,
      closing: () => false,
      apply: () => Promise.resolve({ ok: true }),
      afterUpdate: () => {},
      platform: 'darwin'
    })
    auto.test({})
    auto.onWorkerData(frame({ ...READY, chain: { state: 'ready', version: '1.0.17' } }))
    t.alike(applies(sent), [], 'the e2e’s status stands in for the worker’s')
    auto.onWorkerData(Buffer.from('{"type":"update-status",'))
    t.pass('a frame cut short is let be')
  }
)

test('a wake tells the worker, so its download watch waits again', { skip: isBare }, (t) => {
  const { auto, power } = load(t)
  const { win } = windowOf()
  const told = []
  auto.init({
    getWindow: () => win,
    isProtecting: () => false,
    closing: () => false,
    apply: () => Promise.resolve({ ok: true }),
    afterUpdate: () => {},
    toWorker: (message) => told.push(message),
    platform: 'darwin'
  })
  power.suspend()
  t.alike(told, [], 'not on the way to sleep')
  power.resume()
  t.alike(told, [{ type: 'system-resume' }])
})
