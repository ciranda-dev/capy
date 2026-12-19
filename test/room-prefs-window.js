// the window keeps pinned, muted and read as the account says, its settings the cache it paints
// from; what it kept before goes to the account once. The whole renderer, booted on the fake DOM
// (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const R1 = '1'.repeat(32)
const R2 = '2'.repeat(32)
const R3 = '3'.repeat(32)

test('should follow the account’s pins, mutes and reads', { skip: isBare }, async (t) => {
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
  const settings = await app.load('js/settings.js')
  const state = await app.load('js/views/chat/state.js')
  // What this window kept in its older settings, on this device: a secure room among them
  settings.set('pinnedRooms', [R3, R2])
  settings.set('mutedRooms', [R3])
  settings.set('lastRead', { [R1]: '0017-b' })
  // What the window sent the worker of a type (its legacy plain strings aside)
  const sent = (type) =>
    app.ipc.sent
      .filter(({ data }) => typeof data === 'string' && data.startsWith('{'))
      .map(({ data }) => JSON.parse(data))
      .filter((message) => message.type === type)

  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  const none = { pinned: null, pinnedAt: 0, muted: null, read: '' }
  const rooms = (p1, p2) => ({
    type: 'rooms',
    rooms: [
      { id: R1, name: 'One', invite: 'yry', info: { at: 1 }, prefs: p1 },
      { id: R2, name: 'Two', invite: 'yrz', info: { at: 2 }, prefs: p2 },
      { id: R3, name: 'Secret', invite: null, info: { at: 3 }, secure: {}, prefs: null }
    ]
  })
  app.frame(rooms(none, none))
  await app.settle(20)
  t.alike(
    settings.get('pinnedRooms'),
    [R3, R2],
    'no word on the list yet: the window keeps its own'
  )
  t.alike(settings.get('mutedRooms'), [R3])
  const [migrate] = sent('migrate-room-prefs')
  t.alike(migrate, {
    type: 'migrate-room-prefs',
    pinned: [R3, R2],
    muted: [R3],
    lastRead: { [R1]: '0017-b' }
  })
  app.frame(rooms(none, none))
  await app.settle(20)
  t.is(sent('migrate-room-prefs').length, 1, 'once while it waits for the answer')
  app.frame({ type: 'room-prefs-migrated', done: false })
  await app.settle(5)
  t.alike(settings.get('roomPrefsMigrated'), {}, 'not done: next time')
  app.frame(rooms(none, none))
  await app.settle(20)
  t.is(sent('migrate-room-prefs').length, 2, 'asked again')
  app.frame({ type: 'room-prefs-migrated', done: true })
  await app.settle(5)
  t.alike(settings.get('roomPrefsMigrated'), { [ME]: true })
  app.frame(rooms(none, none))
  await app.settle(20)
  t.is(sent('migrate-room-prefs').length, 2, 'never again for this identity')

  // The account's word: R1 pinned and read on another device, R2 unpinned and muted there
  app.frame(
    rooms(
      { pinned: true, pinnedAt: 50, muted: false, read: '0017-c' },
      { pinned: false, pinnedAt: 40, muted: true, read: '' }
    )
  )
  await app.settle(20)
  t.alike(settings.get('pinnedRooms'), [R3, R1], 'the secure room stays, R2 goes, R1 comes')
  t.alike(settings.get('mutedRooms'), [R3, R2])
  t.is(settings.get('lastRead')[R1], '0017-c', 'read on the other device')
  const one = state.rooms.get(R1)
  t.is(state.isPinnedRoom(one), true)

  // Pinned here: it stays while the list doesn't say it yet, then the list's order
  const two = state.rooms.get(R2)
  state.setPinnedRoom(two, true)
  state.setMuted(two, false)
  t.alike(sent('set-room-pinned').at(-1), { type: 'set-room-pinned', roomId: R2, pinned: true })
  t.alike(sent('set-room-muted').at(-1), { type: 'set-room-muted', roomId: R2, muted: false })
  app.frame(
    rooms(
      { pinned: true, pinnedAt: 50, muted: false, read: '0017-a' },
      { pinned: false, pinnedAt: 40, muted: true, read: '' }
    )
  )
  await app.settle(20)
  t.alike(settings.get('pinnedRooms'), [R2, R3, R1], 'what it asked, until the list says it')
  t.alike(settings.get('mutedRooms'), [R3])
  t.is(settings.get('lastRead')[R1], '0017-c', 'read never goes back')
  app.frame(
    rooms(
      { pinned: true, pinnedAt: 50, muted: false, read: '0017-c' },
      { pinned: true, pinnedAt: 60, muted: false, read: '' }
    )
  )
  await app.settle(20)
  t.alike(settings.get('pinnedRooms'), [R3, R2, R1], 'the latest pinned first')
  app.frame(
    rooms(
      { pinned: false, pinnedAt: 70, muted: true, read: '0017-c' },
      { pinned: true, pinnedAt: 60, muted: false, read: '' }
    )
  )
  await app.settle(20)
  t.alike(settings.get('pinnedRooms'), [R3, R2], 'unpinned on another device')
  t.alike(settings.get('mutedRooms'), [R3, R1])
  state.followAccount('not a list')
  t.alike(settings.get('pinnedRooms'), [R3, R2], 'a list of no shape changes nothing')
})
