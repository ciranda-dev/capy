const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)

function decode(data) {
  try {
    return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
  } catch {
    return null
  }
}

test(
  'should read the ledger again for another account, and when rooms or members change',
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
    const asked = () =>
      app.ipc.sent.map(({ data }) => decode(data)).filter((m) => m?.type === 'get-commitments')
        .length
    const signIn = (key) =>
      app.frame({
        type: 'identity',
        state: 'ready',
        me: { key, tag: key.slice(0, 4), name: 'Ana', look: 1, status: '' }
      })
    const ledger = await app.load('js/commitments.js')

    signIn(ME)
    await app.settle(1300)
    const first = asked()
    t.ok(first >= 1, 'a signed-in account reads its ledger')
    app.frame({ type: 'commitments', owe: [{ with: OTHER, title: 'Send the deck' }], owed: [] })
    await app.settle(5)
    t.is(ledger.commitments().owe.length, 1)

    signIn(ME)
    await app.settle(600)
    t.is(asked(), first, 'the same account sent again reads nothing')
    t.is(ledger.commitments().owe.length, 1)

    app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
    app.frame({ type: 'members', roomId: ROOM, members: [] })
    app.frame({ type: 'room-left', roomId: ROOM })
    await app.settle(600)
    t.is(asked(), first + 1, 'a burst of room changes reads it once')

    signIn(OTHER)
    await app.settle(5)
    t.alike(ledger.commitments(), { owe: [], owed: [] }, 'another account sees nothing of the last')
    await app.settle(600)
    t.is(asked(), first + 2, 'and reads its own')
  }
)
