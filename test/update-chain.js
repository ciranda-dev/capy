// one restart reaches the newest version. A launch right after an update, into a version that still
// isn't the newest, keeps its splash up while the worker looks for the newest and downloads it
// (workers/lib/updates.js, the chain; main applies it, electron/autoupdate.js), with only what the
// worker read and measured on it; "Open Capy now" lets the person in at once. And Settings → About
// says "Up to date" only from the version read at the drive's newest length. The whole renderer,
// booted on the fake DOM (helpers/boot-app.js), fed the worker's frames
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const IDENTITY = {
  type: 'identity',
  state: 'ready',
  me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
}

async function booted(t) {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  return app
}

const status = (chain, more = {}) => ({
  type: 'update-status',
  enabled: true,
  version: '1.0.15',
  state: 'idle',
  chain,
  ...more
})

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
  'the splash stays up while a launch after an update goes on to the newest',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const splash = document.getElementById('splash')
    const line = document.getElementById('splash-status')
    // The worker says the update before who uses the device (workers/main.js)
    app.frame(status({ state: 'checking', version: null, why: null }))
    app.frame(IDENTITY)
    await app.settle(1300)
    t.absent(splash.classList.contains('splash--hidden'), 'the rooms wait')
    t.is(line.textContent, 'Looking for a newer version…')
    const box = splash.querySelector('.splash__chain')
    t.ok(box, 'the chain’s part of the splash')
    t.ok(box.querySelector('.splash__chain-bar').hidden, 'no bar before a download')
    t.absent(box.querySelector('.splash__chain-open').hidden, 'a way in at once')

    // A newer version, as the worker read it on the drive, downloading
    app.frame(status({ state: 'downloading', version: '1.0.17', why: null }))
    app.frame('updating')
    await app.settle(10)
    t.is(line.textContent, 'Updating to v1.0.17…')
    const bar = box.querySelector('.splash__chain-bar')
    t.absent(bar.hidden)
    t.ok(bar.classList.contains('is-unknown'), 'nothing measured yet: no number')
    t.is(box.querySelector('.splash__chain-detail').textContent, '')
    app.frame({
      type: 'update-progress',
      percent: 40,
      bytes: 4e6,
      total: 1e7,
      speed: 1e6,
      peers: 2
    })
    await app.settle(10)
    t.is(bar.getAttribute('aria-valuenow'), '40', 'the percent the worker counted')
    t.absent(bar.classList.contains('is-unknown'))
    t.ok(box.querySelector('.splash__chain-detail').textContent.includes('4.0 MB of about 10 MB'))

    // There and whole: main applies it and relaunches; nothing left to skip
    app.frame(status({ state: 'ready', version: '1.0.17', why: null }))
    await app.settle(10)
    t.is(line.textContent, 'Restarting into v1.0.17…')
    t.ok(box.querySelector('.splash__chain-open').hidden)
    t.absent(splash.classList.contains('splash--hidden'))

    // The apply failed: the window opens, and the card says why
    app.frame(status({ state: 'off', version: '1.0.17', why: 'failed' }))
    await app.settle(1300)
    t.ok(splash.classList.contains('splash--hidden'), 'the rooms show')
    t.absent(splash.querySelector('.splash__chain'), 'the chain’s part is gone')
    t.is(line.textContent, '')
    t.alike(app.uncaught, [])
  }
)

test(
  'Open Capy now lets the person in at once, and the worker hears it',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const splash = document.getElementById('splash')
    app.frame(status({ state: 'downloading', version: '1.0.17', why: null }))
    app.frame(IDENTITY)
    await app.settle(20)
    const open = splash.querySelector('.splash__chain-open')
    t.is(open.textContent, 'Open Capy now')
    open.click()
    await app.settle(1300)
    t.alike(
      sentOf(app, 'update-chain-skip'),
      [{ type: 'update-chain-skip' }],
      'the worker hears it'
    )
    t.ok(splash.classList.contains('splash--hidden'), 'the rooms show at once')
    t.absent(splash.querySelector('.splash__chain'))
    // What the worker says after doesn't bring the splash back
    app.frame(status({ state: 'off', version: '1.0.17', why: 'skipped' }))
    app.frame(status({ state: 'downloading', version: '1.0.17', why: null }))
    await app.settle(20)
    t.ok(splash.classList.contains('splash--hidden'))
  }
)

test('a launch with no chain shows the rooms as it always did', { skip: isBare }, async (t) => {
  const app = await booted(t)
  const splash = document.getElementById('splash')
  app.frame(status(null))
  app.frame(IDENTITY)
  await app.settle(1300)
  t.ok(splash.classList.contains('splash--hidden'))
  t.absent(splash.querySelector('.splash__chain'))
})

test(
  'About says "Up to date" only from the version read at the drive’s newest length',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const { upToDate, cleanStatus } = await app.load('js/views/settings/about.js')
    const clean = (raw) => cleanStatus({ enabled: true, version: '1.0.15', ...raw })
    // A check made and peers found once is not enough
    t.absent(upToDate(clean({ checkedAt: 1000, peersAt: 1000 })), 'peers found is no newest read')
    t.ok(upToDate(clean({ latest: { version: '1.0.15', at: 2000, newer: false } })))
    t.absent(upToDate(clean({ latest: { version: '1.0.17', at: 2000, newer: true } })))
    t.absent(
      upToDate(clean({ latest: { version: '', at: 2000, newer: false } })),
      'no version read'
    )
    t.absent(upToDate(clean({ latest: { version: '1.0.15', at: 0, newer: false } })), 'no time')
    t.absent(upToDate(clean({ latest: { version: '1.0.15', at: 2000 } })), 'newer not said')
    t.absent(
      upToDate({
        ...clean({ latest: { version: '1.0.15', at: 2000, newer: false } }),
        enabled: false
      })
    )
    t.absent(upToDate(null))
    // What the window keeps of it, each field as the type it should be
    t.alike(clean({ latest: { version: 7, at: 'x', newer: 'yes' } }).latest, null)
    t.alike(clean({ latest: { version: '1.0.17', at: 5, newer: 'yes' } }).latest, {
      version: '1.0.17',
      at: 5,
      newer: null
    })
    t.alike(clean({ chain: { state: 'ready', version: '1.0.17', why: null } }).chain, {
      state: 'ready',
      version: '1.0.17',
      why: ''
    })
    t.is(clean({ chain: 'x' }).chain, null)
  }
)

test(
  '1.0.18: a version that needs a newer macOS says which, and nothing tries it again',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const { reasonText, nextText } = await app.load('js/update.js')
    const { cleanStatus } = await app.load('js/views/settings/about.js')
    const held = { reason: 'os-too-old', version: '1.0.18', os: 'macOS', min: '13.0' }
    t.is(reasonText('os-too-old', held), 'Capy v1.0.18 needs macOS 13.0 or later')
    t.is(nextText('os-too-old', {}), '', 'this version stays: nothing to wait for')
    t.is(reasonText('os-too-old', { version: '1.0.18' }), 'Something stopped the update.')
    const clean = cleanStatus({ enabled: true, version: '1.0.17', held })
    t.is(clean.held.min, '13.0', 'About keeps the macOS it needs')
    t.is(reasonText(clean.held.reason, clean.held), 'Capy v1.0.18 needs macOS 13.0 or later')
    t.is(cleanStatus({ held: { reason: 'store-only' } }).held.min, '')
  }
)
