// Settings → Network: ana and bruno share a room, so ana's device has a peer. Ana opens Settings →
// Network and sees a status from her DHT node (not "Checking" once it joined the public DHT), at
// least one peer connected and the UDP port in use, and no DHT version on screen (it goes in Copy
// all only). The address and keys are on the tab, with no Details disclosure. Her IP address is
// masked, shown (an IPv4 address, the one the worker said), then masked again; Copy all (a button
// with its word) puts every row on the clipboard unmasked, the DHT version too, and says Copied;
// Test again answers in plain words; and leaving the tab masks what was shown. The worker pushes
// `network` while the tab is open. What the connections did goes in bug reports only: the worker
// counts it, the tab shows no card for it and Copy all leaves it out
const { clipboard } = require('electron')
const pair = require('../lib/pair')

const ROOM = (h) => `Network tab ${h.tag}`
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/

module.exports = {
  order: 62,
  plan: [['a', 'b']],
  timeout: 360000,
  speech: false,
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await pair.host(h, ROOM(h))
      await settings.open('Network')

      // The status, once the DHT node joined, and the version of the DHT that runs
      const state = await h.expect(
        () => {
          const hero = document.querySelector('.net-hero')
          const status = hero?.dataset.status
          if (!status || status === 'checking') return null
          return {
            status,
            title: hero.querySelector('.set-hero__title')?.textContent,
            pill: hero.querySelector('.net-state')?.textContent
          }
        },
        'a network status from the DHT',
        120000
      )
      h.log('status:', JSON.stringify(state))
      const net = await h.waitMessage(
        'network',
        (m) => m.status !== 'checking' && m.ip,
        120000,
        'the worker says what it sees'
      )
      h.check(/^[0-9a-f]{64}$/.test(net.dhtKey) && net.dhtKey !== net.swarmKey, 'two keys, hex')
      h.check(
        await h.js(
          () =>
            !document.querySelector('.net-hero .chip:not(.net-state)') &&
            !/DHT/.test(document.querySelector('.net-hero')?.textContent || '')
        ),
        'no DHT version on screen'
      )
      h.check(/^\d+\.\d+\.\d+$/.test(net.version), `hyperdht ${net.version}`)

      // At least bruno, and the port the DHT listens on
      await h.expect(
        () => Number(document.querySelectorAll('.net-stat__value')[0]?.textContent) >= 1,
        'at least one peer connected',
        60000
      )
      await h.expect(
        (port) => document.querySelectorAll('.net-stat__value')[1]?.textContent === String(port),
        `the UDP port (${net.port})`,
        { args: [net.port] }
      )

      // The connections: counted by the worker, for reports, and not shown here
      const counted = await h.waitMessage(
        'network',
        (m) => m.connections?.direct >= 1,
        60000,
        'the worker counts a direct connection'
      )
      const conns = counted.connections
      h.log('connections:', JSON.stringify({ ...conns, failures: conns.failures.length }))
      h.check(
        conns.direct + conns.relayed === counted.peers,
        'direct and relayed add up to the peers'
      )
      h.check(
        !(await h.js(() => !!document.querySelector('.net-conns, [data-stat="direct"]'))),
        'no Connections card in the tab'
      )

      // The IP address: masked, shown, masked again. The mask is as long as the address it hides,
      // so the box around it keeps its size
      const ipValue = '.net-key[data-key="ip"] .net-key__value'
      const ipToggle = '.net-key[data-key="ip"] .net-key__toggle'
      h.check(
        await h.js(
          () =>
            !document.querySelector('.net-details') &&
            document.querySelectorAll('.net-panel .net-key').length === 4 &&
            [...document.querySelectorAll('.net-panel .net-key')].every(
              (row) => row.offsetParent !== null
            )
        ),
        'the address and the three keys are on the tab, with no Details disclosure'
      )
      await h.sleep(400)
      await h.shot('network-keys')
      const masked = await h.expect(
        (sel) => {
          const text = document.querySelector(sel)?.textContent || ''
          return /^•+(\.•+)*$/.test(text) ? text : null
        },
        'the IP address hidden by default',
        { args: [ipValue] }
      )
      h.check(masked.length === net.ip.length, 'the mask is as long as the address')
      await h.clickSelector(ipToggle)
      const ip = await h.expect(
        (sel, toggle) =>
          document.querySelector(toggle)?.getAttribute('aria-pressed') === 'true' &&
          document.querySelector(sel)?.textContent,
        'the IP address shown',
        { args: [ipValue, ipToggle] }
      )
      h.check(IPV4.test(ip), `an IPv4 address (${ip === net.ip ? 'the worker’s' : 'another'})`)
      await h.clickSelector(ipToggle)
      await h.expect(
        (sel) => {
          const text = document.querySelector(sel)?.textContent || ''
          return /^•+(\.•+)*$/.test(text) ? text : null
        },
        'the IP address hidden again',
        { args: [ipValue] }
      )
      const keysMasked = await h.js(() =>
        [...document.querySelectorAll('.net-key__value')].every((v) => v.textContent.includes('•'))
      )
      h.check(keysMasked, 'every key masked')

      // Copy all: the clipboard gets every row, unmasked
      await clipboard.writeText('')
      await h.focus()
      await h.click('Copy all', { within: '.net-panel' })
      const copied = await h.poll(
        async () => {
          const text = await clipboard.readText()
          return text.includes('Swarm public key:') ? text : null
        },
        'the details on the clipboard',
        15000
      )
      h.check(copied.includes('DHT: v' + net.version), 'with the DHT version')
      h.check(copied.includes('Swarm public key: ' + net.swarmKey), 'with the swarm key')
      h.check(copied.includes('DHT public key: ' + net.dhtKey), 'with the DHT key')
      h.check(!copied.includes('•'), 'nothing masked')
      await h.expect(
        () => document.querySelector('.net-copy-all')?.textContent === 'Copied',
        'Copy all says Copied'
      )
      h.check(
        !/^(Direct|Failed attempts|Latest failures):/m.test(copied),
        'and no connections in the details'
      )

      // Test again: some DHT nodes answer
      await h.click('Test again', { within: '.net-panel' })
      const result = await h.expect(
        () => {
          const line = document.querySelector('.net-test:not([hidden])')?.textContent || ''
          return /The network answered|didn’t answer|Not on the network yet/.test(line)
            ? line
            : null
        },
        'a test result',
        60000
      )
      h.log('test:', result)
      h.check(/The network answered/.test(result), 'the network answered the test')
      h.check(!/DHT|ms\b/.test(result), 'in plain words')

      // Leaving the tab masks what was shown
      await h.clickSelector(ipToggle)
      await settings.close()
      await settings.open('Network')
      await h.expect(
        (sel) => {
          const text = document.querySelector(sel)?.textContent || ''
          return /^•+(\.•+)*$/.test(text) ? text : null
        },
        'masked again after leaving the tab',
        { args: [ipValue] }
      )
      await h.sleep(600) // the tab fades in
      await h.shot('network')
      h.signal('a-done')
    },
    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.untilFile('a-done', 300000) // stays connected while ana looks
    }
  }
}
