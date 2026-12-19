const pair = require('../lib/pair')

const ROOM = (h) => `Quality ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

const WRITE = 'pear:worker:writeIPC:/workers/main.js'

let wrapped = null
function throttle(on) {
  const { ipcMain } = require('electron')
  const handlers = ipcMain._invokeHandlers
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
      if (++seen % 2 === 0) return false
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

      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some(
            (el) => el.textContent.trim().startsWith(name)
          ),
        'bruno is in my call',
        { args: [BRUNO(h)], ms: 120000 }
      )
      await h.sleep(2000)

      h.check(throttle(true), 'the frames start dropping')
      h.signal('throttled')

      await h.untilFile('b-red')

      const bruno = await h.tile(BRUNO(h))
      h.check(bruno?.quality === 'good', `bruno's link is fine on my side (${bruno?.quality})`)
      const mine = await h.tile('Ana')
      h.check(mine?.quality === 'good', `my own connection is fine on my side (${mine?.quality})`)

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

      await h.expect(
        (name) =>
          document.querySelector('#pane-call .call__note')?.textContent.includes(name) === true,
        'a note says her connection is poor',
        { args: [ANA(h)], ms: 30000 }
      )
      h.check(true, 'the note says her connection is poor')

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
