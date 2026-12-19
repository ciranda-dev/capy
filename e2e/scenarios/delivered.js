const ROOM = (h) => `Delivered ${h.tag}`
const HELD = 'Written while Bruno was away'

module.exports = {
  order: 12,
  plan: [['a', 'b'], ['a-offline'], ['a-again', 'b-again']],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-in', 240000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      const invite = await h.untilFile('invite')
      await h.joinRoom(invite, ROOM(h))
      h.signal('b-in')
    },

    async 'a-offline'(h) {
      h.check((await h.booted()) === 'main', 'ana is back on her own')
      await h.roomOpen(ROOM(h), 60000)
      await h.sendMessage(HELD)
      await h.expect(
        () => {
          const status = document.querySelector('#pane-chat .group--mine .group__status')
          return (
            status &&
            !status.classList.contains('group__status--delivered') &&
            !status.classList.contains('group__status--seen') &&
            status.textContent.trim() === 'Sent'
          )
        },
        'the message says Sent: nobody has it',
        60000
      )
    },

    async 'a-again'(h) {
      h.check((await h.booted()) === 'main', 'ana opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      await h.expect(
        () =>
          document
            .querySelector('#pane-chat .group--mine .group__status--delivered')
            ?.textContent.trim() === 'Delivered',
        'the message says Delivered: his device has it',
        120000
      )
      await h.untilFile('b-read', 240000)
      await h.expect(
        () =>
          document
            .querySelector('#pane-chat .group--mine .group__status--seen')
            ?.textContent.trim() === 'Seen',
        'and Seen: he read it',
        120000
      )
    },

    async 'b-again'(h) {
      h.check((await h.booted()) === 'main', 'bruno comes back online')
      await h.roomOpen(ROOM(h), 60000)
      await h.expectMessage(HELD, 180000)
      await h.focus()
      // the read receipt goes a moment after the window gets focus, so wait or it never leaves
      await h.sleep(2500)
      h.signal('b-read')
    }
  }
}
