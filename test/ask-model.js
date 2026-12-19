const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/views/call/ask-model.js (Ask to join): what the lobby says while the room's switch
// holds you, and when an owner's or an admin's device chimes and notifies. An ES module with no
// imports, read and evaluated here as test/call-pages.js does

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'ask-model.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const names = [...SOURCE.matchAll(/^(?:function|const) (\w+)/gm)].map((m) => m[1])
// eslint-disable-next-line no-new-func
const model = new Function(SOURCE + `\nreturn { ${names.join(', ')} }`)()
const { lobbyState, clockOf, asksOf, createGate, joinModeOf } = model
const { ASK_AGAIN, ASKING_FOR, UNLINKED_FOR, CHIME_AGAIN, KEPT_ROWS } = model

const key = (n) => String(n).repeat(64).slice(0, 64)

test('lobbyState: before asking, the words say who is there and who lets you in', (t) => {
  t.alike(lobbyState({ people: 1 }), { heading: 'ask', who: 'oneInCall', button: 'ask', left: 0 })
  t.is(lobbyState({ people: 2 }).who, 'inCall')
  t.is(lobbyState({ people: 0, online: 1 }).who, 'nobody', 'nobody in it, a host online')
  t.is(lobbyState({ people: 0, online: 0 }).who, 'nobodyNoHost', 'and none online: said so')
  t.is(lobbyState().heading, 'ask', 'nothing known: before')
})

test('lobbyState: waiting says what this device knows, measured', (t) => {
  const waiting = { phase: 'waiting', since: 1000 }
  t.is(lobbyState({ ...waiting, now: 1500 }).button, 'asking', 'Asking… for its first 2 s')
  t.is(lobbyState({ ...waiting, now: 1000 + ASKING_FOR }).button, 'waiting', 'then Waiting…')
  const now = 10000
  t.is(lobbyState({ ...waiting, now, hosts: 1 }).who, 'oneHost')
  t.is(lobbyState({ ...waiting, now, hosts: 2 }).who, 'twoHosts')
  t.is(lobbyState({ ...waiting, now, hosts: 3 }).who, 'hostsInCall')
  t.is(lobbyState({ ...waiting, now, online: 2 }).who, 'waiting', 'a host online, nothing heard')
  t.is(
    lobbyState({ ...waiting, now, online: 2, heard: true }).who,
    'reached',
    'its ask reached them'
  )
  t.is(lobbyState({ ...waiting, now }).who, 'noneOnline', 'no host online at all')
  t.is(lobbyState({ ...waiting, now, hosts: 1, unlinkedSince: now - 2000 }).who, 'oneHost')
  t.is(
    lobbyState({ ...waiting, now, hosts: 1, unlinkedSince: now - UNLINKED_FOR }).who,
    'unlinked',
    'nobody of the room reached for 10 s'
  )
  t.is(lobbyState({ ...waiting, now }).heading, 'waiting')
})

test('lobbyState: denied counts down a minute, then asks again', (t) => {
  const until = 1000 + ASK_AGAIN * 1000
  const first = lobbyState({ phase: 'denied', until, now: 1000 })
  t.alike(first, { heading: 'denied', who: 'denied', button: 'againIn', left: 60 })
  t.is(lobbyState({ phase: 'denied', until, now: until - 1500 }).left, 2, 'rounded up')
  t.alike(lobbyState({ phase: 'denied', until, now: until }).button, 'again', 'then live')
  t.is(lobbyState({ phase: 'denied', until, now: until + 5000 }).left, 0)
})

test('joinModeOf: a Join asks while the switch holds you, and is none in the minute after a denial', (t) => {
  t.alike(joinModeOf({ holds: false, deniedAt: 0, now: 1 }), { mode: 'join', left: 0 })
  t.alike(joinModeOf({ holds: true, now: 1 }), { mode: 'ask', left: 0 }, 'asks')
  t.alike(joinModeOf({ holds: true, deniedAt: 1000, now: 1000 }), { mode: 'denied', left: 60 })
  t.is(joinModeOf({ holds: true, deniedAt: 1000, now: 59500 }).left, 2, 'rounded up')
  t.alike(
    joinModeOf({ holds: true, deniedAt: 1000, now: 1000 + ASK_AGAIN * 1000 }),
    { mode: 'ask', left: 0 },
    'then it asks again'
  )
  t.alike(joinModeOf(), { mode: 'join', left: 0 }, 'nothing known: Join')
})

test('clockOf: the countdown in mono', (t) => {
  t.is(clockOf(59), '0:59')
  t.is(clockOf(60), '1:00')
  t.is(clockOf(5.7), '0:05')
  t.is(clockOf(-3), '0:00')
})

test('asksOf: who asks, first first, each keeping its place', (t) => {
  const sent = [
    { key: key(1), call: 'c', ms: 500 },
    { key: key(2), call: 'c', ms: 2000 },
    { key: key(1), call: 'c', ms: 0 }, // twice: once
    { key: 'not a key', call: 'c' },
    null,
    { key: key(3), call: null, ms: -4 }
  ]
  const list = asksOf(sent, [], 10000)
  t.alike(
    list.map((row) => row.key),
    [key(2), key(1), key(3)],
    'by when they were first seen'
  )
  t.is(list[2].at, 10000, 'a time that is no time is now')
  t.absent(list[0].older)
  t.ok(asksOf([{ key: key(4), call: 'c', ms: 0, older: true }])[0].older, 'an app that can’t ask')
  t.is(list[2].call, '')
  const again = asksOf([{ key: key(1), call: 'c', ms: 0 }], list, 99999)
  t.is(again[0].at, list.find((row) => row.key === key(1)).at, 'its place kept')
  t.alike(asksOf('nobody'), [], 'a list that isn’t one is nobody')
})

test('createGate: one chime per asker a minute, one notification per asker per call', (t) => {
  const gate = createGate()
  t.ok(gate.chime('r', key(1), 0))
  t.absent(gate.chime('r', key(1), CHIME_AGAIN - 1), 'not again within the minute')
  t.ok(gate.chime('r', key(2), 0), 'someone else')
  t.ok(gate.chime('r', key(1), CHIME_AGAIN), 'after it')
  t.ok(gate.notify('r', 'call', key(1)))
  t.absent(gate.notify('r', 'call', key(1)), 'never twice for one call')
  t.ok(gate.notify('r', 'next', key(1)), 'a new call is new')
  t.ok(gate.notify('other', 'call', key(1)))
  gate.forget('r')
  t.ok(gate.notify('r', 'call', key(1)), 'the call over: forgotten')
  t.ok(gate.chime('r', key(1), CHIME_AGAIN + 1))
  t.absent(gate.notify('other', 'call', key(1)), 'another room’s kept')
  gate.clear()
  t.ok(gate.notify('r', 'call', key(1)), 'logged out: forgotten')
  t.is(KEPT_ROWS, 6)
})
