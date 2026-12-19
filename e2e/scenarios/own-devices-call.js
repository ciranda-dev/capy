const flows = require('../lib/flows')

const ROOM = (h) => `Both of mine ${h.tag}`
const MINE = 'You (other device)'

const otherTiles = (h) =>
  h.js(() =>
    [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].map((el) =>
      el.textContent.trim()
    )
  )

module.exports = {
  order: 46,
  plan: [['a', 'laptop']],
  timeout: 600000,
  speech: false,
  roles: {
    async a(h) {
      const words = await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      h.signal('a-words', words.join(' '))
      await h.untilFile('laptop-in', 420000)

      await h.startCall()
      h.signal('desk-calling')
      await h.untilFile('laptop-joined', 180000)
      await h.expect(
        (want) => {
          const names = [
            ...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')
          ].map((el) => el.textContent.trim())
          return names.length === 1 && names[0] === want
        },
        'the laptop is a tile of mine, "You (other device)", not a second person',
        { args: [MINE], ms: 60000 }
      )
      await h.shot('own-devices-desk')
      h.signal('desk-saw')
      await h.untilFile('laptop-done', 120000)
      await h.leaveCall()
    },

    async laptop(h) {
      await h.booted()
      const words = (await h.untilFile('a-words', 300000)).split(' ')
      const where = await flows.restore(h, words)
      if (where === 'pairing') await flows.enterRestored(h)
      await h.expect(
        (want) =>
          [...document.querySelectorAll('#sidebar button.room-row .room-row__name')].some(
            (el) => el.textContent.trim() === want
          ),
        'the room is on the laptop',
        { args: [ROOM(h)], ms: 180000 }
      )
      await h.listenTones()
      h.signal('laptop-in')

      await h.untilFile('desk-calling', 180000)
      const since = Date.now()
      await h.expect(
        (want) => {
          const ring = document.querySelector('.ring')
          return (
            !!ring &&
            !ring.hidden &&
            ring.classList.contains('ring--quiet') &&
            ring.querySelector('#ring-title')?.textContent.trim() === want
          )
        },
        'the laptop shows "Your call is on another device", quietly',
        { args: ['Your call is on another device'], ms: 60000 }
      )
      await h.shot('own-devices-card')
      await h.sleep(5000)
      const rang = (await h.tones(since)).some((tone) => tone.hz > 600)
      h.check(!rang, 'no ringtone for a call of your own')

      await h.clickSelector('.ring .ring__btn--join')
      await h.lobbyJoin()
      h.signal('laptop-joined')
      await h.expect(
        (want) => {
          const names = [
            ...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')
          ].map((el) => el.textContent.trim())
          return names.length === 1 && names[0] === want
        },
        'the desk is a tile of mine here too',
        { args: [MINE], ms: 60000 }
      )
      const names = await otherTiles(h)
      h.check(!names.some((name) => name.startsWith('Ana')), 'ana is not in the call twice')
      await h.untilFile('desk-saw', 120000)
      await h.leaveCall()
      h.signal('laptop-done')
    }
  }
}
