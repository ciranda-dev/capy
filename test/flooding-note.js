// A member this computer stopped taking in: the worker's `writer-flooding` puts a quiet note in
// that room, in plain words, with Dismiss, and for whoever runs the room the remove behind its
// confirm. The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const WRITER = 'c'.repeat(64)

test(
  'should say in the room who it stopped taking in, and offer the remove',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
    // the app's own console lines stay out of the test's output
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
    app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
    const members = (bo) => ({
      type: 'members',
      roomId: ROOM,
      members: [{ key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true }, bo]
    })
    const bo = { key: BO, name: 'Bo', tag: 'bbbb', look: 2, runs: true }
    app.frame(members(bo))
    await app.settle(20)
    const note = () => document.querySelector('.flood-note')
    t.ok(note().hidden, 'nothing to say yet')

    app.frame({ type: 'writer-flooding', roomId: ROOM, key: 'nothex', reason: 'flooding' })
    app.frame({
      type: 'writer-flooding',
      roomId: ROOM,
      key: WRITER,
      reason: 'flooding',
      identity: BO
    })
    await app.settle(20)
    t.absent(note().hidden, 'the note shows in the room')
    t.ok(
      note().textContent.includes(
        'Capy stopped taking in what Bo sends in this room on this computer: it came faster than Capy accepts.'
      )
    )
    const remove = note().querySelector('.flood-note__remove')
    t.ok(remove, 'whoever runs the room may remove them')
    remove.click()
    await app.settle(20)
    const confirm = document.querySelector('.trust-confirm__remove')
    t.ok(confirm, 'the remove asks first')
    confirm.click()
    await app.settle(20)
    t.alike(
      sentOf('set-banned').map(({ roomId, key, banned }) => ({ roomId, key, banned })),
      [{ roomId: ROOM, key: BO, banned: true }]
    )

    // removed: the note goes; let back in, it's there again until it is dismissed
    app.frame(members({ ...bo, banned: true }))
    await app.settle(20)
    t.ok(note().hidden, 'someone removed has no note')
    app.frame(members({ ...bo, runs: false }))
    await app.settle(20)
    t.absent(note().hidden)
    t.absent(note().querySelector('.flood-note__remove'), 'no remove for whoever doesn’t run it')
    note().querySelector('.flood-note__close').click()
    await app.settle(20)
    t.ok(note().hidden, 'dismissed')

    // a device the room can't name, and a block that can't be read
    app.frame({ type: 'writer-flooding', roomId: ROOM, key: 'd'.repeat(64), reason: 'bad-block' })
    await app.settle(20)
    t.ok(
      note().textContent.includes(
        'Capy stopped taking in what one device sends in this room on this computer: something it sent can’t be read.'
      )
    )
    t.is(sentOf('writer-flooding').length, 0, 'nothing of it goes to the worker')
  }
)
