// The dot on a room's avatar in the list: a room of two (you and one other) lights it while the
// other is online, in the colour of the status they picked; a group has no dot, and its row's
// tooltip says how many of the others are online, only while someone is. Only people connected now
// count. The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const CY = 'c'.repeat(64)
const DI = 'd'.repeat(64)
const PAIR = '1'.repeat(64)
const GROUP = '2'.repeat(64)

test('should light the dot of a room of two only', { skip: isBare }, async (t) => {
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
  app.frame({
    type: 'rooms',
    rooms: [
      { id: PAIR, name: 'Bo and me', invite: 'one', info: { at: 1 } },
      { id: GROUP, name: 'Team', invite: 'two', info: { at: 2 } }
    ]
  })
  const me = { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, online: true }
  const person = (key, name, online, extra = {}) => ({
    key,
    name,
    tag: key.slice(0, 4),
    look: 2,
    online,
    ...extra
  })
  const members = (roomId, list) => app.frame({ type: 'members', roomId, members: [me, ...list] })
  const row = (id) => document.querySelector(`#sidebar .room-row[data-room="${id}"]`)
  const dot = (id) => row(id)?.querySelector('.avatar__online') || null

  members(PAIR, [person(BO, 'Bo', false)])
  members(GROUP, [person(BO, 'Bo', false), person(CY, 'Cy', false)])
  await app.settle(30)
  t.absent(dot(PAIR), 'a room of two whose other is offline: no dot, though you are online')
  t.absent(dot(GROUP), 'a group with nobody else online: no dot')
  t.absent(row(GROUP).getAttribute('title'), 'and nothing to say')

  members(PAIR, [person(BO, 'Bo', true, { presence: 'busy' })])
  members(GROUP, [person(BO, 'Bo', true), person(CY, 'Cy', false)])
  await app.settle(30)
  t.ok(dot(PAIR), 'the other one of a room of two online: the dot')
  t.ok(dot(PAIR).classList.contains('avatar__online--busy'), 'in the status they picked')
  t.absent(dot(GROUP), 'one of a group online: still no dot')
  t.is(row(GROUP).getAttribute('title'), '1 of 2 online', 'the tooltip says who')

  // Someone who left, or was removed, isn't counted: a group that is two now is a pair
  members(GROUP, [person(BO, 'Bo', true), person(CY, 'Cy', true, { left: true })])
  await app.settle(30)
  t.ok(dot(GROUP), 'a group whose third one left is a room of two')
  members(GROUP, [
    person(BO, 'Bo', true),
    person(CY, 'Cy', true, { banned: true }),
    person(DI, 'Di', true)
  ])
  await app.settle(30)
  t.absent(dot(GROUP))
  t.is(row(GROUP).getAttribute('title'), '2 of 2 online', 'the removed one is not counted')
})
