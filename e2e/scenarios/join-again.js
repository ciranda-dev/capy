const ROOM = (h) => `Again ${h.tag}`
const GONE = (h) => `Offline ${h.tag}`
const OWN = (h) => `Own ${h.tag}`
const PENDING = '#sidebar ul.side__rooms [data-pending]'

module.exports = {
  order: 12,
  plan: [['c'], ['a', 'b']],
  timeout: 360000,
  speech: false,
  roles: {
    async c(h) {
      await h.signUp(`Carla ${h.tag}`, { look: 3 })
      await h.createRoom(GONE(h))
      await h.shareInvite(GONE(h), 'invite-gone')
    },

    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-done', 300000)
    },

    async b(h) {
      const calls = require('../lib/calls')(h)
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      const invite = (await h.untilFile('invite')).trim()
      await h.joinRoom(invite, ROOM(h))
      await h.createRoom(OWN(h))
      await calls.record()

      const asked = h.worker.messages.length
      await h.newRoomMenu('Join a room')
      await h.type('#join-invite', invite)
      await h.clickSelector('.modal-dialog button[type=submit]')
      await h.roomOpen(ROOM(h), 60000)
      h.check(true, 'the room he is in opens instead')
      await calls.expectToast('already in this room', 'it says he’s already in it')
      h.check(
        h.worker.messages.slice(asked).some((m) => m.type === 'room-existing'),
        'the worker joined nothing'
      )
      await h.expect(
        (want) =>
          !document.querySelector('.modal-overlay') &&
          !document.querySelector('#sidebar [data-pending]') &&
          [...document.querySelectorAll('#sidebar ul.side__rooms .room-row__name')].filter(
            (el) => el.textContent.trim() === want
          ).length === 1,
        'his list has the room once, and no join waits',
        { args: [ROOM(h)] }
      )
      const listed = h.worker.messages.filter((m) => m.type === 'rooms').pop()
      h.check(
        listed.rooms.filter((room) => room.name === ROOM(h)).length === 1,
        'the worker lists it once'
      )

      const gone = (await h.untilFile('invite-gone')).trim()
      await waitInBackground(h, gone)
      await h.js((selector) => {
        const row = document.querySelector(selector)
        const box = row.getBoundingClientRect()
        row.dispatchEvent(
          new window.MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: box.left + 20,
            clientY: box.top + 10
          })
        )
      }, PENDING)
      await h.click('Cancel joining', { within: '.menu' })
      await calledOff(h, 'a right-click on the Joining… row calls the join off')

      await waitInBackground(h, gone)
      await h.key(PENDING, 'F10', { shiftKey: true })
      await h.click('Cancel joining', { within: '.menu' })
      await calledOff(h, 'Shift+F10 on the Joining… row calls it off too')
      await h.sleep(3000)
      h.check(
        !h.worker.messages.some((m) => m.type === 'error' && m.request === 'join-room'),
        'a join called off answers no error'
      )
      h.check(
        !h.worker.messages.some(
          (m) => m.type === 'rooms' && m.rooms.some((r) => r.name === GONE(h))
        ),
        'and no room of it ever came'
      )
      h.signal('b-done')
    }
  }
}

async function waitInBackground(h, invite) {
  await h.newRoomMenu('Join a room')
  await h.type('#join-invite', invite)
  await h.clickSelector('.modal-dialog button[type=submit]')
  await h.click('Wait in the background', { within: '.modal-dialog' })
  await h.expect(
    (selector) => !document.querySelector('.modal-overlay') && !!document.querySelector(selector),
    'the join waits in the Joining… row',
    { args: [PENDING] }
  )
}

function calledOff(h, what) {
  return h.expect(
    () =>
      !document.querySelector('#sidebar [data-pending]') &&
      !document.querySelector('.menu') &&
      !document.querySelector('.modal-overlay'),
    what,
    10000
  )
}
