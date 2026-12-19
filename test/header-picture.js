const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const PHOTO = 'data:image/webp;base64,UklGRhYAAABXRUJQVlA4IAoAAAAwAQCdASoBAAEAAA=='

test(
  'should keep the room’s picture, and the focus on it, while the room changes around it',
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
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    const rooms = (extra = {}) => ({
      type: 'rooms',
      rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {}, ...extra }]
    })
    const members = (bo) => ({
      type: 'members',
      roomId: ROOM,
      members: [{ key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true }, bo]
    })
    app.frame(rooms())
    app.frame(members({ key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: false }))
    await app.settle(20)
    const picture = () =>
      document.querySelector('#pane-chat .chat-header__avatar .avatar[data-zoom]')
    const first = picture()
    t.ok(first, 'the header has the room’s picture, a button')
    first.focus()

    app.frame(members({ key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: true, role: 'admin' }))
    app.frame(rooms({ call: [{ key: BO, ms: 1 }] }))
    await app.settle(20)
    t.is(picture(), first, 'the same picture after the members and a call changed')
    t.is(document.activeElement, first, 'the focus is still on it')

    app.frame(rooms({ photo: PHOTO }))
    await app.settle(20)
    const second = picture()
    t.not(second, first, 'a new picture is a new button')
    t.ok(second.querySelector('img.avatar__photo'), 'showing the picture')
    t.is(document.activeElement, second, 'the focus moved to it')

    document.body.focus()
    app.frame(rooms({ photo: PHOTO, name: 'Renamed' }))
    await app.settle(20)
    t.not(picture(), second, 'a new name is a new button')
    t.is(picture().dataset.name, 'Renamed')
    t.is(document.activeElement, document.body, 'the focus wasn’t on it, and isn’t taken')
  }
)
