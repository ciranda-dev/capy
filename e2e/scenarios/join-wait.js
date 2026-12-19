// A join that waits: ana makes a room, writes its invite and goes offline; bruno, in a room of
// his own, pastes the invite while nobody in ana's room is online. His dialog waits with Close
// and Wait in the background, and about 10 s later tucks itself into the Joining… row by itself
// (at the top of his list, where the room will land, lit for a moment, the focus on it); the
// row opens it again, and Wait in the background and Esc put it away at once, the join still
// going. Then ana comes back online and lets his device in: he hasn't touched the app since, so
// the room opens by itself, on top of his list, and the row goes.
const ROOM = (h) => `Waiting ${h.tag}`
const OWN = (h) => `Own ${h.tag}`
const WAITING = 'Waiting for a member’s Capy to let you in…'

module.exports = {
  order: 11,
  // ana's app starts again only once bruno's join has waited
  plan: [
    ['a', 'b'],
    ['b-join', [{ until: 'b-waited' }, 'a-again']]
  ],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.createRoom(OWN(h))
    },

    async 'b-join'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.roomOpen(OWN(h), 60000)
      const invite = await h.untilFile('invite')
      await h.newRoomMenu('Join a room')
      await h.type('#join-invite', invite.trim())
      await h.clickSelector('.modal-dialog button[type=submit]')
      await waitingDialog(h, 'the join waits, with Close and Wait in the background')
      const since = Date.now()
      await h.expect(
        () => !!document.querySelector('#sidebar ul.side__rooms > li:first-child [data-pending]'),
        'the Joining… row tops the room list, where the room will land'
      )

      // Nobody let him in: the dialog gets out of the way by itself
      await h.expect(
        () =>
          !document.querySelector('.modal-overlay') &&
          !!document.querySelector('#sidebar ul.side__rooms [data-pending].is-flashing'),
        'the dialog tucks itself into the Joining… row, which lights up',
        20000
      )
      const after = Date.now() - since
      h.check(after > 8000, `after about 10 s of waiting (${Math.round(after / 1000)} s)`)
      h.check(
        await h.js(() => document.activeElement?.dataset.pending === 'join'),
        'the focus goes to the Joining… row'
      )

      // The row opens it again; Wait in the background puts it away at once
      await h.clickSelector('#sidebar ul.side__rooms [data-pending]')
      await waitingDialog(h, 'the row opens the waiting dialog again')
      await h.click('Wait in the background', { within: '.modal-dialog' })
      await h.expect(
        () => !document.querySelector('.modal-overlay'),
        'Wait in the background puts it away',
        5000
      )
      // and Esc too, the join still going
      await h.clickSelector('#sidebar ul.side__rooms [data-pending]')
      await waitingDialog(h, 'the waiting dialog once more')
      await h.key('.modal-dialog', 'Escape')
      await h.expect(
        () =>
          !document.querySelector('.modal-overlay') &&
          !!document.querySelector('#sidebar ul.side__rooms [data-pending]'),
        'Esc puts it away, and the join goes on'
      )
      h.signal('b-waited')

      // ana is back and lets this device in: nothing was touched here, so the room opens
      await h.roomOpen(ROOM(h), 180000)
      h.check(true, 'the room opens by itself once ana lets this device in')
      await h.expect(
        (want) => {
          const names = [...document.querySelectorAll('#sidebar ul.side__rooms button.room-row')]
            .filter((el) => !el.dataset.pending)
            .map((el) => el.querySelector('.room-row__name')?.textContent.trim())
          return (
            !document.querySelector('#sidebar [data-pending]') &&
            JSON.stringify(names) === JSON.stringify(want)
          )
        },
        'the Joining… row is gone, and the room is on top of the list',
        { args: [[ROOM(h), OWN(h)]] }
      )
      h.signal('b-in')
      await h.untilFile('a-done')
    },

    async 'a-again'(h) {
      h.check((await h.booted()) === 'main', 'ana comes back online')
      await h.roomOpen(ROOM(h), 60000)
      await h.untilFile('b-in', 240000)
      await h.expect(
        () =>
          /2 members/.test(document.querySelector('#pane-chat .chat-header__meta')?.textContent),
        'bruno is in the room'
      )
      h.signal('a-done')
    }
  }
}

// The join dialog waiting, with its two buttons
function waitingDialog(h, what) {
  return h.expect(
    (text) => {
      const dialog = document.querySelector('.modal-dialog')
      if (!dialog?.textContent.includes(text)) return false
      const buttons = [...dialog.querySelectorAll('.actions button')]
      return buttons.map((b) => b.textContent.trim()).join('|') === 'Close|Wait in the background'
    },
    what,
    { args: [WAITING] }
  )
}
