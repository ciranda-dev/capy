const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const CY = 'c'.repeat(64)
const ROOM = 'e'.repeat(64)
const OTHER = 'f'.repeat(64)

test(
  'should show a huddle in the room without ringing, and drop in with one tap',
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
    const sentOf = (type) =>
      app.ipc.sent
        .map(({ data }) => {
          try {
            return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
          } catch {
            return null
          }
        })
        .filter((message) => message?.type === type)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    app.frame({
      type: 'rooms',
      rooms: [
        { id: ROOM, name: 'Team', invite: 'one', info: { at: 2 } },
        { id: OTHER, name: 'Other', invite: 'two', info: { at: 1 } }
      ]
    })
    const members = [
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, online: true },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: true },
      { key: CY, name: 'Cy', tag: 'cccc', look: 3, online: true }
    ]
    for (const roomId of [ROOM, OTHER]) app.frame({ type: 'members', roomId, members })
    await app.settle(20)
    const bar = () => document.querySelector('.huddle')
    const ring = () => document.querySelector('.ring')
    t.ok(bar().hidden, 'no call, no huddle bar')

    const call = (roomId, people) =>
      app.frame({ type: 'call', roomId, people, callId: 'c1', callMs: 1000, limit: 64 })
    call(ROOM, [
      { key: BO, ms: 1000, speaking: false, huddle: true },
      { key: CY, ms: 900, speaking: false, huddle: true }
    ])
    await app.settle(30)
    t.ok(ring().hidden, 'a huddle rings nobody')
    t.absent(bar().hidden, 'the room shows the huddle')
    t.is(bar().querySelector('.huddle__names').textContent, 'Bo, Cy', 'and who is in it')
    t.is(bar().querySelectorAll('.huddle__faces .avatar').length, 2)
    const join = bar().querySelector('.huddle__join')
    t.is(join.getAttribute('aria-label'), 'Join the huddle, 2 in it')
    t.is(
      document.querySelector('.chat-header__call').getAttribute('aria-label'),
      'Join the huddle, 2 in it'
    )
    const preview = document.querySelector(`.room-row[data-room="${ROOM}"] .room-row__preview`)
    t.is(preview.textContent, 'In the huddle: Bo, Cy')

    call(OTHER, [{ key: BO, ms: 1000, speaking: false, huddle: false }])
    await app.settle(30)
    t.absent(ring().hidden, 'a call still rings')

    const settings = await app.load('js/settings.js')
    settings.set('joinWithMic', false)
    join.click()
    await app.settle(30)
    const joined = sentOf('join-call')
    t.is(joined.length, 1, 'one tap joins, with no lobby')
    t.alike(joined[0], { type: 'join-call', roomId: ROOM, askToJoin: true, huddle: true })

    call(ROOM, [
      { key: ME, ms: 10, speaking: false, huddle: true, me: true },
      { key: BO, ms: 1000, speaking: false, huddle: true }
    ])
    await app.settle(30)
    t.ok(bar().hidden, 'in it, the bar goes away')

    call(OTHER, [{ key: BO, ms: 1000, speaking: false, huddle: true }])
    await app.settle(20)
    call(OTHER, [{ key: BO, ms: 1000, speaking: false, huddle: false }])
    await app.settle(20)
    const other = document.querySelector(`.room-row[data-room="${OTHER}"] .room-row__call`)
    t.is(
      other.getAttribute('aria-label'),
      '1 in the call',
      'a call that stops being a huddle says so'
    )
  }
)

test(
  'should start a huddle from the call menu, and stay quiet about one on your other device',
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
    const sentOf = (type) =>
      app.ipc.sent
        .map(({ data }) => {
          try {
            return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
          } catch {
            return null
          }
        })
        .filter((message) => message?.type === type)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    app.frame({
      type: 'rooms',
      rooms: [
        { id: ROOM, name: 'Team', invite: 'one', info: { at: 2 } },
        { id: OTHER, name: 'Other', invite: 'two', info: { at: 1 } }
      ]
    })
    const members = [
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, online: true },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: true }
    ]
    for (const roomId of [ROOM, OTHER]) app.frame({ type: 'members', roomId, members })
    await app.settle(20)

    app.frame({
      type: 'call',
      roomId: OTHER,
      people: [],
      mine: [{ ms: 1000, speaking: false, huddle: true }],
      callId: 'c2',
      callMs: 1000,
      limit: 64
    })
    await app.settle(30)
    t.ok(document.querySelector('.ring').hidden, 'your huddle on another device: no card')
    const preview = document.querySelector(`.room-row[data-room="${OTHER}"] .room-row__preview`)
    t.is(preview.textContent, 'In the huddle: you')

    document.querySelector('.call-pill__more').click()
    await app.settle(20)
    const start = document.querySelector('.call-pill__huddle')
    t.ok(start, 'the call menu offers a huddle')
    start.click()
    await app.settle(60)
    t.alike(sentOf('join-call'), [
      { type: 'join-call', roomId: ROOM, askToJoin: true, huddle: true }
    ])
    t.absent(document.querySelector('.lobby'), 'no lobby')
    t.absent(document.querySelector('.is-calling'), 'and nobody is being called')
  }
)
