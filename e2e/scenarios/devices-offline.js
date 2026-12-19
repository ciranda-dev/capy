// A variant of `devices`: the author is offline when the new device comes. Ana's desk makes a room,
// cris joins it and writes a run of messages, the desk reads them, and cris quits. Only then ana's
// laptop is linked from the desk (Add a device there, Link to my account here, Accept there; the
// laptop never sees the 24 words): the room comes over, and every one of cris's messages opens
// there from the keys the desk holds (none waits for its key: the laptop wasn't there to get them
// from cris, and his key box has no copy for it). The unit test carries the case of more messages
// than one round asks for (test/keyrounds.js)
const flows = require('../lib/flows')

const ROOM = (h) => `Cris away ${h.tag}`
const HELLO = 'From the desk, before the laptop'
const COUNT = 60 // more than the 50 newest a room looks at when only a few came (room.js WINDOW)
const LINE = (h, i) => `Cris ${i} of ${COUNT} ${h.tag}`

module.exports = {
  order: 45,
  // cris quits before the laptop starts
  plan: [['a', ['c', 'laptop']]],
  timeout: 600000,
  speech: false,
  roles: {
    // ana's desk
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.sendMessage(HELLO)
      await h.shareInvite(ROOM(h))
      await h.expectMessage(LINE(h, COUNT), 240000)
      await h.expect(readable, `the desk reads all ${COUNT} of cris's messages`, {
        args: [lines(h)],
        ms: 60000
      })
      h.signal('desk-read')
      // cris quits; then the laptop is added from here
      await h.untilFile('laptop-ready', 300000)
      h.signal('device-link', await flows.addDevice(h))
      await flows.accept(h, { after: 'link-asked' })
      await flows.backToRooms(h)
      await h.untilFile('laptop-done', 540000)
    },

    async c(h) {
      await h.signUp(`Cris ${h.tag}`, { look: 3 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      await h.expectMessage(HELLO)
      for (let i = 1; i <= COUNT; i++) await h.sendMessage(LINE(h, i))
      await h.untilFile('desk-read', 240000)
      // and cris quits: his app is off before the laptop starts
    },

    // ana's laptop: linked from the desk, with cris offline
    async laptop(h) {
      await h.booted()
      h.signal('laptop-ready')
      await flows.link(h, await h.untilFile('device-link', 300000))
      h.check(
        !h.worker.messages.some((m) => m.type === 'identity' && m.me),
        'nothing of the account came before Accept'
      )
      h.signal('link-asked')
      await h.click('Open Capy', { within: '#view-onboarding', timeout: 180000 })
      await h.tour()
      await h.until(() => document.getElementById('app').dataset.view === 'main', 'the rooms')
      h.check(true, 'the desk added the laptop')
      await h.expect(
        (want) =>
          [...document.querySelectorAll('#sidebar button.room-row .room-row__name')].some(
            (el) => el.textContent.trim() === want
          ),
        `${ROOM(h)} is on the laptop`,
        { args: [ROOM(h)], ms: 180000 }
      )
      await h.openRoom(ROOM(h))
      await h.expectMessage(HELLO, 180000)
      await h.expect(
        readable,
        `all ${COUNT} of cris's messages open on the laptop, cris offline, none waiting for its key`,
        { args: [lines(h)], ms: 180000 }
      )
      await h.shot('devices-offline')
      h.signal('laptop-done')
    }
  }
}

function lines(h) {
  return Array.from({ length: COUNT }, (_, i) => LINE(h, i + 1))
}

// In the page: every text shows in the open room, and no bubble waits for its key
function readable(texts) {
  const bubbles = [...document.querySelectorAll('#pane-chat .bubble[data-id]')]
  const shown = new Set(
    bubbles.map((el) => el.querySelector('.bubble__text')?.textContent.trim()).filter(Boolean)
  )
  if (!texts.every((text) => shown.has(text))) return false
  return !bubbles.some((el) => /Waiting for this message/.test(el.textContent))
}
