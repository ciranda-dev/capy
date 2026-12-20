const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const DHT = 'b'.repeat(64)
const SWARM = 'c'.repeat(64)

test(
  'should copy the whole network tab with Copy all, on its click only',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js')
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    t.teardown(() => {
      console.log = quiet
      app.close()
    })
    const copied = []
    navigator.clipboard.writeText = (text) => {
      copied.push(text)
      return Promise.resolve()
    }
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
    })
    await app.settle(1300)
    const events = await app.load('js/events.js')
    events.emit('open-settings', { tab: 'network' })
    await app.settle(50)
    app.frame({
      type: 'network',
      status: 'good',
      reason: null,
      relay: true,
      version: '6.34.1',
      peers: 4,
      port: 49737,
      ip: '203.0.113.7',
      nat: 'consistent',
      dhtKey: DHT,
      swarmKey: SWARM
    })
    await app.settle(20)
    const panel = document.querySelector('.net-panel')
    t.ok(panel, 'the Network tab')
    t.absent(panel.textContent.includes('203.0.113.7'), 'the address is masked on screen')
    const button = panel.querySelector('.net-copy-all')
    t.ok(button, 'Copy all')
    t.is(button.textContent, 'Copy all', 'a button with its word, not a glyph alone')
    t.alike(copied, [], 'nothing copied before the click')

    button.click()
    await app.settle(20)
    t.is(copied.length, 1, 'one copy, on the click')
    const lines = copied[0].split('\n')
    t.is(lines[0], 'Capy · Network')
    t.ok(lines.includes('Status: Connected to the network · Direct connections'), 'the status')
    t.ok(lines.includes('NAT type: Consistent'), 'the NAT')
    t.ok(lines.includes('Local port: 49737 (UDP)'), 'the port')
    t.ok(lines.includes('Peers connected: 4'))
    t.ok(lines.includes('IP address: 203.0.113.7'), 'the address, unmasked')
    t.ok(lines.includes('Public key: ' + ME), 'the identity key')
    t.ok(lines.includes('DHT public key: ' + DHT))
    t.ok(lines.includes('Swarm public key: ' + SWARM))
    t.absent(/•/.test(copied[0]), 'nothing masked in it')
    t.is(button.textContent, 'Copied', 'it says so')
    t.ok(button.classList.contains('is-copied'))
    t.absent(panel.textContent.includes('203.0.113.7'), 'and the screen stays masked')
    await app.settle(1700)
    t.is(button.textContent, 'Copy all', 'then it is Copy all again')
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)

async function open(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
  })
  await app.settle(1300)
  const events = await app.load('js/events.js')
  events.emit('open-settings', { tab: 'network' })
  await app.settle(50)
  const panel = document.querySelector('.net-panel')
  const shown = () => ({
    title: panel.querySelector('.set-hero__title').textContent,
    pill: panel.querySelector('.net-state').textContent,
    line: panel.querySelector('.set-hero__lede').textContent
  })
  const send = async (message) => {
    app.frame(message)
    await app.settle(10)
  }
  const mode = (active) =>
    send({ type: 'bootstrap', nodes: [], mode: active, active: { nodes: [], mode: active } })
  return { app, panel, shown, send, mode }
}

test('should say the local network’s state in each mode', { skip: isBare }, async (t) => {
  const { app } = await open(t)
  const { stateOf } = await app.load('js/views/settings/network.js')

  t.alike(stateOf({ status: 'nearby' }, 'nearby'), {
    tone: 'ok',
    title: 'On the local network',
    pill: 'Local network only',
    line: 'Devices on this network reach you directly, without the internet.'
  })
  t.alike(
    stateOf({ status: 'nearby' }, 'public'),
    {
      tone: 'warm',
      title: 'On the local network',
      pill: 'No internet',
      line: 'Capy reaches the devices on this network until the internet is back.'
    },
    'the public mode moved to the local network while the internet is down'
  )
  t.is(stateOf({ status: 'nearby' }).pill, 'Local network only', 'before the mode is known')
  t.alike(stateOf({ status: 'offline' }, 'nearby'), {
    tone: 'danger',
    title: 'Offline',
    pill: 'The local network isn’t answering',
    line: 'Check your Wi-Fi or cable. Messages sync when you are back.'
  })
  const lan = { host: '192.168.1.20', nodes: 1, blocked: true, failed: false }
  t.alike(
    stateOf({ status: 'offline' }, 'nearby', lan, 'darwin'),
    {
      tone: 'danger',
      title: 'Offline',
      pill: 'Capy can’t use the local network',
      line: 'Turn Capy on in System Settings → Privacy & Security → Local Network, then restart Capy.'
    },
    'blocked: the cause, as the advanced card says it'
  )
  t.is(
    stateOf({ status: 'offline' }, 'nearby', { ...lan, blocked: false, failed: true }).pill,
    'The local network didn’t start'
  )
  t.is(
    stateOf({ status: 'offline' }, 'public', lan).pill,
    'The network isn’t answering',
    'the local network is only read in its own mode'
  )
  t.is(stateOf({ status: 'offline' }).line, 'Check your internet. Messages sync when you are back.')
  t.is(
    stateOf({ status: 'good' }, 'nearby').line,
    'Your router keeps its port, so direct connections can be punched through it.',
    'the public statuses read as before'
  )
})

test(
  'should head the network tab with the local network in the nearby mode',
  { skip: isBare },
  async (t) => {
    const { app, shown, send, mode } = await open(t)

    await send({ type: 'network', status: 'good', peers: 2, port: 49737 })
    t.is(shown().title, 'Connected to the network')

    await mode('nearby')
    await send({ type: 'network', status: 'nearby', peers: 1, port: 49737 })
    t.alike(shown(), {
      title: 'On the local network',
      pill: 'Local network only',
      line: 'Devices on this network reach you directly, without the internet.'
    })

    await send({ type: 'network', status: 'offline', peers: 0, port: 49737 })
    t.is(shown().pill, 'The local network isn’t answering')

    await send({ type: 'nearby', host: '192.168.1.20', nodes: 1, blocked: true, failed: false })
    t.is(shown().pill, 'Capy can’t use the local network', 'the worker said why')

    await mode('public')
    await send({ type: 'network', status: 'nearby', peers: 1, port: 49737 })
    t.is(shown().pill, 'No internet', 'the running mode decides, read from the worker')
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)

test(
  'should say how the local network answered a test in the nearby mode',
  { skip: isBare },
  async (t) => {
    const { app, panel, send, mode } = await open(t)
    const result = () => panel.querySelector('.net-test').textContent

    await mode('nearby')
    await send({
      type: 'network',
      status: 'offline',
      peers: 0,
      port: 49737,
      test: { at: 1, asked: 3, answered: 0 }
    })
    t.is(result(), 'The local network didn’t answer.')

    await send({
      type: 'network',
      status: 'nearby',
      peers: 1,
      port: 49737,
      test: { at: 2, asked: 3, answered: 2 }
    })
    t.is(result(), 'The local network answered.')

    await mode('public')
    t.is(result(), 'The network answered. You’re connected.')
    await send({
      type: 'network',
      status: 'offline',
      peers: 0,
      port: 49737,
      test: { at: 3, asked: 3, answered: 0 }
    })
    t.is(result(), 'The network didn’t answer. Check your internet.')
    t.alike(app.uncaught, [], 'nothing thrown')
  }
)
