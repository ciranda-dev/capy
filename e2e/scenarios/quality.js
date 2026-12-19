// the connection quality in a call. Ana's app drops some of the audio frames on their way to the
// worker, the way a bad link drops them: the frames that never came are the gaps in the sequence
// numbers, and Bruno's app measures them — her tile turns red, the note says her connection is
// poor, and a tap on the signal says the frames are being lost. Ana's own app still sees Bruno's
// link as fine (each side judges its own), and when the frames come again the signal goes back to
// green. The Insights tab's Connection section has a card for every person, and one for your own
// connection.
const pair = require('../lib/pair')

const ROOM = (h) => `Quality ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

// The channel the window writes the worker through (electron/main.js)
const WRITE = 'pear:worker:writeIPC:/workers/main.js'

// Drops some of the audio frames on their way to the worker, the way a bad link drops them:
// the frames that never came are the gaps in the sequence numbers. The app's own handler is
// wrapped, so the frames it drops never reach the worker at all
let wrapped = null // the app's own handler, while the frames are dropping
function throttle(on) {
  const { ipcMain } = require('electron')
  const handlers = ipcMain._invokeHandlers // Electron's own map of the invoke handlers
  if (!handlers) return false
  if (!on) {
    if (!wrapped) return false
    handlers.set(WRITE, wrapped)
    wrapped = null
    return true
  }
  const original = handlers.get(WRITE)
  if (!original) return false
  wrapped = original
  let seen = 0
  handlers.set(WRITE, (event, data) => {
    if (typeof data === 'string' && data.includes('"type":"audio"')) {
      if (++seen % 2 === 0) return false // this frame never leaves this app
    }
    return original(event, data)
  })
  return true
}

module.exports = {
  order: 30,
  plan: [['a', 'b']],
  timeout: 420000,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h), ANA(h))
      await h.startCall()
      h.signal('calling')

      // Bruno is in the call: the frames start going out
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some(
            (el) => el.textContent.trim().startsWith(name)
          ),
        'bruno is in my call',
        { args: [BRUNO(h)], ms: 120000 }
      )
      await h.sleep(2000) // the frames of a call, going out

      // The link goes bad: half of the frames never leave this app
      h.check(throttle(true), 'the frames start dropping')
      h.signal('throttled')

      await h.untilFile('b-red')

      // Each side judges its own link: bruno's frames still come, so his side is fine here
      const bruno = await h.tile(BRUNO(h))
      h.check(bruno?.quality === 'good', `bruno's link is fine on my side (${bruno?.quality})`)
      const mine = await h.tile('Ana')
      h.check(mine?.quality === 'good', `my own connection is fine on my side (${mine?.quality})`)

      // And the frames come again
      h.check(throttle(false), 'the frames come again')
      h.signal('a-open')
      await h.untilFile('b-done')
    },

    async b(h) {
      await pair.guest(h, ROOM(h), BRUNO(h))
      await h.untilFile('calling')
      await h.answerRing()
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some(
            (el) => el.textContent.trim().startsWith(name)
          ),
        'ana is in my call',
        { args: [ANA(h)], ms: 120000 }
      )

      // The signal is there, and green while the link is fine
      await h.expect(
        (name) => {
          const tile = [
            ...document.querySelectorAll('#pane-call .call__tile[data-tile^="person:"]')
          ].find((el) => el.querySelector('.call__name')?.textContent.trim().startsWith(name))
          return tile?.querySelector('.call__signal')?.dataset.level === 'good'
        },
        "ana's tile shows a green signal",
        { args: [ANA(h)], ms: 60000 }
      )

      // Her frames start to be lost: the signal turns red
      await h.untilFile('throttled')
      await h.expect(
        (name) => {
          const tile = [
            ...document.querySelectorAll('#pane-call .call__tile[data-tile^="person:"]')
          ].find((el) => el.querySelector('.call__name')?.textContent.trim().startsWith(name))
          return tile?.querySelector('.call__signal')?.dataset.level === 'poor'
        },
        "ana's tile turns red",
        { args: [ANA(h)], ms: 60000 }
      )
      h.check(true, "ana's tile turns red on my side")

      // The note says whose it is
      await h.expect(
        (name) =>
          document.querySelector('#pane-call .call__note')?.textContent.includes(name) === true,
        'a note says her connection is poor',
        { args: [ANA(h)], ms: 30000 }
      )
      h.check(true, 'the note says her connection is poor')

      // A tap on the signal says why
      await h.js((name) => {
        const tile = [
          ...document.querySelectorAll('#pane-call .call__tile[data-tile^="person:"]')
        ].find((el) => el.querySelector('.call__name')?.textContent.trim().startsWith(name))
        tile?.querySelector('.call__signal')?.click()
      }, ANA(h))
      await h.expect(
        () => document.querySelector('.tip')?.textContent.includes('Audio is getting lost'),
        'the tip says the audio is getting lost',
        { ms: 10000 }
      )
      h.check(true, 'a tap on the signal says the frames are being lost')

      // The Insights tab's Connection section: a card for you and one for her, hers red
      const rows = await h.until(
        () => {
          const section = document.querySelector('.call-ins .conn')
          const list = [...(section?.querySelectorAll('.conn-card') || [])].map((card) => ({
            name: card.querySelector('.conn-card__name')?.textContent.trim(),
            quality: card.dataset.level || null
          }))
          return list.length > 1 ? list : null
        },
        'the Connection section with a card for each person',
        { ms: 30000 }
      )
      h.check(rows[0].name === 'You', `the section starts with your own card (${rows[0].name})`)
      h.check(
        rows.every((row) => row.quality === 'good' || row.quality === 'poor'),
        `every card has a level (${rows.map((row) => row.name + ': ' + row.quality).join(', ')})`
      )
      h.signal('b-red')

      // Her frames come again: the signal goes back to green
      await h.untilFile('a-open')
      await h.expect(
        (name) => {
          const tile = [
            ...document.querySelectorAll('#pane-call .call__tile[data-tile^="person:"]')
          ].find((el) => el.querySelector('.call__name')?.textContent.trim().startsWith(name))
          return tile?.querySelector('.call__signal')?.dataset.level === 'good'
        },
        "ana's tile goes back to green",
        { args: [ANA(h)], ms: 60000 }
      )
      h.check(true, "ana's tile goes back to green when the frames come again")
      h.signal('b-done')
    }
  }
}
