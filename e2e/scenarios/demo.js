const { createCapy } = require('../lib/capy')
const kit = require('../lib/kit')
const pair = require('../lib/pair')

const ROOM = 'Product team'
const ANA = 'Ana'
const BRUNO = 'Bruno'
const HELLO = 'Hi Bruno, welcome to the room!'
const REPLY = 'Thanks Ana, happy to be here'
const CAPTION = 'The notes from last week'
const FILE = 'notes.pdf'
const CALL = 'Shall we go over them on a call?'
const BYE = 'Great call, thanks!'
const LATER = 'See you tomorrow, Bruno'
const PACE = 1100
const KEY = 55

module.exports = {
  order: 200,
  simple: true,
  plan: [['a', 'b']],
  timeout: 600000,
  roles: {
    async a(h) {
      const p = paced(h)
      await p.signUp(ANA)
      await h.sleep(PACE)
      await p.createRoom(ROOM)
      await p.shareInvite(ROOM)
      await h.untilFile('joined', 300000)
      await pair.online(h)
      await h.sleep(1500)

      await p.sendMessage(HELLO)
      await h.expectMessage(REPLY, 120000)
      await h.sleep(1500)

      await kit.sendFiles(p, [h.fixtures.file('pdf')], CAPTION)
      h.check(true, `${FILE} is in the room with its caption`)
      h.signal('file-sent')
      await h.untilFile('b-file', 180000)
      await p.sendMessage(CALL)
      await h.sleep(1500)

      await p.header('Start video call')
      await h.until(() => !!document.querySelector('.lobby__join'), 'the lobby')
      await h.sleep(2500)
      await p.lobbyJoin({ camera: true })
      h.check(true, 'started a video call from the lobby')
      h.signal('calling')
      await media(h, BRUNO)
      h.signal('a-saw')
      await h.untilFile('b-saw', 180000)
      await h.sleep(4000)
      await h.panelTab('insights')
      await h.sleep(7000)
      await p.leaveCall('End call for everyone')
      h.check(true, 'ended the call for everyone')
      await h.expectMessage(BYE, 120000)
      await h.sleep(1200)
      await p.sendMessage(LATER)
      await h.untilFile('b-done', 120000)
      await h.sleep(2500)
    },

    async b(h) {
      const p = paced(h)
      await p.signUp(BRUNO, { look: 2 })
      await h.sleep(PACE)
      await p.joinRoom(await h.untilFile('invite', 300000), ROOM)
      h.check(true, 'joined the room by its invite')
      h.signal('joined')
      await pair.online(h)

      await h.expectMessage(HELLO, 120000)
      await h.sleep(1500)
      await p.sendMessage(REPLY)

      await h.untilFile('file-sent', 240000)
      await h.expect(
        (caption, name) =>
          [...document.querySelectorAll('#pane-chat .bubble--files[data-id]')].some(
            (el) =>
              el.querySelector('.bubble__text')?.textContent.trim() === caption &&
              el.querySelector('.file-card .file-card__name')?.textContent === name
          ),
        `ana's ${FILE} shows as a card with its caption`,
        { ms: 120000, args: [CAPTION, FILE] }
      )
      h.signal('b-file')

      await h.untilFile('calling', 240000)
      await h.until(() => document.querySelector('.ring')?.hidden === false, 'the ring', 60000)
      await h.sleep(2500)
      await p.answerRing({ camera: true })
      h.check(true, "answered ana's ring with the camera on")
      await media(h, ANA)
      h.signal('b-saw')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        180000
      )
      h.check(true, 'the call ended for everyone')
      await h.sleep(2000)
      await p.sendMessage(BYE)
      await h.expectMessage(LATER, 120000)
      await h.sleep(2500)
      h.signal('b-done')
    }
  }
}

function paced(h) {
  const p = { ...h }
  p.click = async (...args) => {
    await h.click(...args)
    await h.sleep(PACE)
  }
  p.clickSelector = async (...args) => {
    await h.clickSelector(...args)
    await h.sleep(PACE)
  }
  p.type = async (selector, text, opts) => {
    if (selector === '#join-invite') {
      await h.type(selector, text, opts)
    } else {
      const chars = Array.from(text)
      for (let i = 1; i <= chars.length; i++) {
        await h.type(selector, chars.slice(0, i).join(''), opts)
        await h.sleep(KEY)
      }
    }
    await h.sleep(PACE / 2)
  }
  Object.assign(p, createCapy(p))
  return p
}

async function media(h, other) {
  await h.expect(
    (name) =>
      [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some((el) =>
        el.textContent.trim().startsWith(name)
      ),
    `${other}'s tile is in the call`,
    { ms: 90000, args: [other] }
  )
  const sample = () =>
    h.js((want) => {
      const tile = [
        ...document.querySelectorAll('#pane-call .call__tile[data-tile^="person:"]')
      ].find((el) => el.querySelector('.call__name')?.textContent.trim().startsWith(want))
      const canvas = tile?.querySelector('canvas.call__video')
      if (!canvas || canvas.width === 300) return null
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let sum = 0
      let lit = 0
      for (let i = 0; i < data.length; i += 4 * 97) {
        sum = (sum * 31 + data[i] + data[i + 1] * 7 + data[i + 2] * 13) % 1000000007
        if (data[i] + data[i + 1] + data[i + 2] > 60) lit++
      }
      return { size: canvas.width + 'x' + canvas.height, sum, lit }
    }, other)
  const first = await h.poll(sample, `${other}'s camera frames`, 90000)
  const second = await h.poll(
    async () => {
      const now = await sample()
      return now && now.sum !== first.sum ? now : null
    },
    `${other}'s camera frames to change`,
    30000
  )
  h.check(first.lit > 0 && second.lit > 0, `${other}'s camera moves on the tile (${first.size})`)
  const start = h.worker.counts.audio || 0
  await h.poll(() => (h.worker.counts.audio || 0) - start >= 50, 'voice frames', 90000)
  h.check(true, `${other}'s voice frames arrive`)
}
