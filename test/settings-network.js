// Settings → Network's Copy all: one button, with its word, that puts the whole tab on the
// clipboard as plain text (the status, the NAT, the port, the address and the keys, unmasked, for a
// report) and says Copied. Nothing is copied before the click, and the rows stay masked on screen.
// The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const DHT = 'b'.repeat(64)
const SWARM = 'c'.repeat(64)

test(
  'should copy the whole network tab with Copy all, on its click only',
  { skip: isBare },
  async (t) => {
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
