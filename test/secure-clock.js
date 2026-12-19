const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = '5'.repeat(64)
const MINUTE = 60 * 1000

test('should show when a secure room is erased', { skip: isBare }, async (t) => {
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
  const secure = await app.load('js/views/chat/secure.js')
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  const eraseAt = Date.now() + 23 * 60 * MINUTE + 10 * MINUTE - 30000
  const rooms = (at) => ({
    type: 'rooms',
    rooms: [
      {
        id: ROOM,
        name: 'Vault',
        invite: 'x'.repeat(112),
        info: { at: 1 },
        secure: { capacity: 2, eraseAt: at }
      }
    ]
  })
  app.frame(rooms(eraseAt))
  const members = (owner) =>
    app.frame({
      type: 'members',
      roomId: ROOM,
      members: [
        { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner, online: true },
        { key: BO, name: 'Bo', tag: 'bbbb', look: 2, owner: !owner, online: true }
      ]
    })
  members(true)
  await app.settle(30)

  const clock = () => document.querySelector('#pane-chat .chat-header__erase-at')
  const row = () => document.querySelector(`#sidebar .room-row[data-room="${ROOM}"]`)
  t.is(clock().querySelector('time').textContent, 'Erases in 23 h 10 min', 'rounded up')
  t.absent(clock().hidden)
  t.is(
    clock().parentElement.lastElementChild,
    clock(),
    'last on the header’s line: nothing after it moves'
  )
  t.ok(row().querySelector('.room-row__erase').textContent.startsWith('Erases in 23 h 10 min'))
  t.ok(
    document
      .querySelector('#pane-chat .empty-room__rule')
      ?.textContent.includes('erased when its call ends, or 24 hours after it was made'),
    'its welcome says the rule'
  )
  const erase = document.querySelector('#pane-chat .chat-header__erase')
  t.ok(erase, 'its owner’s erase is a button with words')
  t.is(erase.textContent.trim(), 'Erase now')

  members(false)
  await app.settle(30)
  t.absent(document.querySelector('#pane-chat .chat-header__erase'), 'a member’s is the icon')

  app.frame({ type: 'call', roomId: ROOM, people: [{ key: BO, name: 'Bo' }] })
  await app.settle(30)
  t.is(clock().querySelector('time').textContent, 'Erases when the call ends')
  t.ok(clock().title.includes('at the latest'), 'and by when at the latest')
  app.frame({ type: 'call', roomId: ROOM, people: [] })
  await app.settle(30)

  app.frame(rooms(Date.now() + 42 * MINUTE - 1000))
  await app.settle(30)
  t.is(clock().querySelector('time').textContent, 'Erases in 42 min')
  t.ok(clock().classList.contains('is-soon'))
  const note = document.querySelector('#pane-chat .secure-note')
  t.ok(note.classList.contains('secure-note--soon'))
  t.ok(note.textContent.includes('erased in 42 min, on every device in it'))

  const now = 1000000
  t.is(secure.eraseClock({ eraseAt: now + 30000 }, false, now).text, 'Erases in under a minute')
  t.is(secure.eraseClock({ eraseAt: now + 2 * 60 * MINUTE }, false, now).text, 'Erases in 2 h')
  t.is(secure.eraseClock({ eraseAt: now - 1 }, false, now).text, 'Erasing now…')
  t.is(
    secure.eraseClock({ eraseAt: now + 5 * MINUTE }, true, now).text,
    'Erases when the call ends, or in 5 min at the latest',
    'in its last hour the call’s line says the time too'
  )
  t.is(secure.eraseClock({}, false, now).text, '', 'no time from the worker: nothing said')
})
