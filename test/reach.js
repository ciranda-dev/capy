// The truth when a link is missing. A device that reached nobody of its rooms for a few minutes
// says why, once, from what the worker's network.js measured, and nothing when nothing on its side
// is in the way; a call with someone in it who has no link to you counts them and never says "peer
// to peer". The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const CY = 'c'.repeat(64)
const ROOM = '1'.repeat(64)
const SECURE = '2'.repeat(64)

async function start(t) {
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
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Team', invite: 'one', info: { at: 1 } }] })
  const me = { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, online: true }
  const person = (key, name) => ({ key, name, tag: key.slice(0, 4), look: 2, online: false })
  app.frame({ type: 'members', roomId: ROOM, members: [me, person(BO, 'Bo'), person(CY, 'Cy')] })
  await app.settle(20)
  return app
}

// How many times the window asked the worker for its network status
function asked(app) {
  return app.ipc.sent.filter(({ data }) => {
    try {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data)
      return JSON.parse(text).type === 'get-network'
    } catch {
      return false
    }
  }).length
}

test(
  'should say what is in the way, from what was measured, or nothing',
  { skip: isBare },
  async (t) => {
    const app = await start(t)
    const { noteOf, reachOf } = await app.load('js/views/chat/reach.js')
    const { roomFor } = await app.load('js/views/chat/state.js')

    const room = roomFor(ROOM)
    t.alike(reachOf([room]), { others: 2, linked: 0 }, 'two others, no link')
    room.peers = 1
    t.alike(reachOf([room]), { others: 2, linked: 1 })
    const secure = roomFor(SECURE)
    secure.secure = { capacity: 2 }
    secure.peers = 5
    t.alike(reachOf([room, secure, null]), { others: 2, linked: 1 }, 'a secure room is its own net')
    room.peers = -3
    t.is(reachOf([room]).linked, 0, 'nothing broken counts')

    const since = 1000
    t.is(noteOf(null, since, 'darwin'), null)
    const offline = noteOf({ status: 'offline' }, since, 'darwin')
    t.is(offline.title, 'Capy can’t reach anyone from this network')
    t.ok(offline.body.includes('Some offices and hotels block'))
    t.is(offline.help, 'Try another network, such as your phone’s hotspot.')
    t.alike(noteOf({ status: 'checking' }, since), offline, 'never on the DHT is the same')
    const loss = noteOf({ status: 'limited', reason: 'loss' }, since, 'darwin')
    t.is(loss.help, 'Move closer to the Wi-Fi, or try another network.')

    const fine = {
      status: 'good',
      connections: { failures: [{ code: 'PEER_NOT_FOUND', at: 500 }] }
    }
    t.is(noteOf(fine, since, 'darwin'), null, 'a dial that failed before is not now')
    const gone = {
      status: 'good',
      connections: { failures: [{ code: 'PEER_NOT_FOUND', at: 2000 }] }
    }
    t.is(noteOf(gone, since, 'darwin'), null, 'a device that isn’t there says nothing of this side')
    t.is(noteOf({ status: 'limited', reason: 'nat' }, since, 'darwin'), null, 'no failure: nothing')
    const failed = { code: 'HOLEPUNCH_ABORTED', at: 2000, relay: false, retry: null }
    const direct = noteOf(
      { status: 'good', connections: { failures: [failed, null] } },
      since,
      'linux'
    )
    t.is(direct.title, 'Capy can’t connect to the people in your rooms')
    t.is(direct.body, 'It finds other devices, but no connection to them opens.')
    t.is(direct.help, 'If a VPN is on, turn it off, or try another network.')
    const viaRelay = { ...failed, retry: { relay: true, opened: false } }
    const relayed = noteOf(
      { status: 'good', connections: { failures: [viaRelay] } },
      since,
      'win32'
    )
    t.ok(relayed.body.endsWith('not even through the relay.'))
    t.ok(
      relayed.help.startsWith('Check that Windows’ firewall lets Capy in'),
      'on Windows, its firewall'
    )
  }
)

test(
  'should show the card once, after a while alone, and put it away when a link opens',
  { skip: isBare },
  async (t) => {
    const app = await start(t)
    const { mountReach } = await app.load('js/views/chat/reach.js')
    let clock = 10000
    const { card } = mountReach({ after: 40, now: () => clock, platform: 'win32' })
    document.body.append(card)
    const failure = {
      code: 'HOLEPUNCH_DOUBLE_RANDOMIZED_NATS',
      at: 10500,
      relay: true,
      retry: null
    }
    const network = { type: 'network', status: 'good', connections: { failures: [failure] } }

    app.frame({ type: 'peers', roomId: ROOM, count: 0 })
    await app.settle(20)
    t.ok(card.hidden, 'not at once')
    t.is(asked(app), 0)
    clock = 11000
    await app.settle(60)
    t.is(asked(app), 1, 'after a while, the window asks the worker what it measured')
    app.frame(network)
    await app.settle(20)
    t.absent(card.hidden, 'and says it')
    t.ok(card.textContent.includes('not even through the relay'))
    t.ok(card.textContent.includes('Windows Security'))

    app.frame({ type: 'peers', roomId: ROOM, count: 1 })
    await app.settle(20)
    t.ok(card.hidden, 'a link opened: it goes by itself')
    app.frame({ type: 'peers', roomId: ROOM, count: 0 })
    await app.settle(80)
    t.is(asked(app), 1, 'and never again in this run')
  }
)

test(
  'should say nothing when the network is fine, and let Got it put it away',
  { skip: isBare },
  async (t) => {
    const app = await start(t)
    const { mountReach } = await app.load('js/views/chat/reach.js')
    const quiet = mountReach({ after: 20 })
    app.frame({ type: 'peers', roomId: ROOM, count: 0 })
    await app.settle(50)
    app.frame({ type: 'network', status: 'good', connections: { failures: [] } })
    await app.settle(20)
    t.ok(quiet.card.hidden, 'nobody else online, nothing on this side in the way: nothing to say')

    // A link that comes while the worker is asked: nothing is said
    const raced = mountReach({ after: 20 })
    app.frame({ type: 'members', roomId: ROOM, members: [] })
    await app.settle(10)
    app.frame({
      type: 'members',
      roomId: ROOM,
      members: [{ key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: false }]
    })
    await app.settle(50)
    app.frame({ type: 'peers', roomId: ROOM, count: 2 })
    await app.settle(10)
    app.frame({ type: 'network', status: 'offline' })
    await app.settle(20)
    t.ok(raced.card.hidden, 'the link came first')

    const shown = mountReach({ after: 20 })
    app.frame({ type: 'peers', roomId: ROOM, count: 0 })
    await app.settle(50)
    app.frame({ type: 'network', status: 'offline' })
    await app.settle(20)
    t.absent(shown.card.hidden)
    const [network, ok] = shown.card.querySelectorAll('button')
    let opened = null
    const events = await app.load('js/events.js')
    events.on('open-settings', (command) => (opened = command))
    network.click()
    t.alike(opened, { tab: 'network' }, 'Network opens Settings → Network')
    ok.click()
    t.ok(shown.card.hidden, 'Got it puts it away')
  }
)

test(
  'should count who in a call has no link to you, and never say peer to peer then',
  { skip: isBare },
  async (t) => {
    const app = await start(t)
    const { unlinkedIn, headcount, routeLabel } = await app.load('js/views/call/limit.js')
    const people = [{ key: BO, ms: 1000, speaking: false }]
    app.frame({
      type: 'call',
      roomId: ROOM,
      people,
      callId: 'c1',
      callMs: 1000,
      limit: 64,
      unlinked: 1
    })
    await app.settle(20)
    t.is(unlinkedIn(ROOM), 1)
    const count = document.querySelector('.join-call__count')
    t.is(
      count.textContent,
      '2',
      'the room’s Join call counts both: Bo, and the one Bo says is in it'
    )
    app.frame({ type: 'call', roomId: ROOM, people, limit: 64, unlinked: 'many' })
    t.is(unlinkedIn(ROOM), 0, 'what isn’t a count is none')
    app.frame({ type: 'call', roomId: ROOM, people, limit: 2, unlinked: 9 })
    t.is(unlinkedIn(ROOM), 2, 'never more than the call takes')
    t.is(unlinkedIn('another room'), 0)

    // The call's header: everyone in it, who has no link to you, and never "peer to peer" then
    const inIt = [
      { key: ME, me: true },
      { key: BO, quality: { relayed: false } }
    ]
    t.is(headcount(inIt, 0), '2 in call')
    t.is(headcount(inIt, 1), '3 in call · 1 not connected to you')
    t.is(headcount(null, 0), '1 in call', 'you, alone in it')
    t.is(routeLabel(inIt, 0), 'end-to-end encrypted, peer to peer')
    t.is(routeLabel(inIt, 1), 'end-to-end encrypted', 'not peer to peer with someone unreached')
    const relayed = [
      { key: ME, me: true },
      { key: BO, quality: { relayed: true } }
    ]
    t.is(routeLabel(relayed, 1), 'end-to-end encrypted, through a relay')
    t.is(
      routeLabel([...relayed, { key: CY }], 0),
      'end-to-end encrypted, some of it through a relay'
    )
    t.is(routeLabel(null), 'end-to-end encrypted, peer to peer')
  }
)
