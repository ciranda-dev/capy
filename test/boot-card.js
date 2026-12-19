// the splash never waits for ever. A worker that says it couldn't start ('boot-failed') turns it
// into a still "Capy couldn't start" card, with what happened, the worker's own words (redacted by
// it), Show the log, Copy diagnostics and Try again; a worker that answers after all takes the card
// away. The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)

test('should show "Capy couldn’t start" when the worker says so', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const bridge = globalThis.bridge
  const asked = []
  bridge.showLog = () => asked.push('log') && Promise.resolve(true)
  bridge.diagnostics = () => asked.push('diagnostics') && Promise.resolve('Capy 1.0.11')
  bridge.restartWorker = () => asked.push('restart') && Promise.resolve(true)

  const splash = document.getElementById('splash')
  app.frame({
    type: 'boot-failed',
    reason: 'locked',
    message: 'File descriptor could not be locked'
  })
  await app.settle(20)
  const card = splash.querySelector('.boot-card')
  t.ok(card, 'the card is up')
  t.ok(splash.classList.contains('splash--failed'), 'in place of the status line, nothing moving')
  t.is(card.querySelector('.boot-card__title').textContent, 'Capy couldn’t start')
  t.ok(
    card.textContent.includes('most often another Capy left running'),
    'what happened, in plain words'
  )
  t.is(card.querySelector('.boot-card__detail').textContent, 'File descriptor could not be locked')
  const buttons = card.querySelectorAll('button')
  t.alike(
    [...buttons].map((button) => button.textContent),
    ['Show the log', 'Copy diagnostics', 'Try again']
  )
  buttons[0].dispatchEvent(new window.Event('click'))
  await app.settle(5)
  t.alike(asked, ['log'], 'Show the log asks main for the folder')

  // The worker answered after all: the card goes, the app opens
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(20)
  t.absent(splash.querySelector('.boot-card'), 'gone once the worker says who uses the device')
  t.absent(splash.classList.contains('splash--failed'))
})
