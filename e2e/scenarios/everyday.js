// The everyday flows of two people who just installed Capy, in one run: ana signs up (two steps)
// and creates a room (the sidebar then asks her to save her 24 words), bruno signs up and joins it
// by its invite, they exchange messages, ana sends a file and bruno saves it (the same bytes), ana
// starts a video call and bruno answers its ring (each sees the other's camera move and hears the
// other's voice frames), and then both quit and open Capy again: still signed in, the room, its
// messages and the file there, and a message each way lands. Each step leaves a screenshot in the
// work dir's shots/. CI runs it against the installed snap, strictly confined (CAPY_E2E_SNAP_BIN,
// .github/workflows/linux-stores.yml); here it runs against this tree's app like every other
// scenario
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const kit = require('../lib/kit')
const pair = require('../lib/pair')

const ROOM = (h) => `Everyday ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const HELLO = 'Hi Bruno, welcome to the room'
const REPLY = 'Thanks Ana, your message is here'
const CAPTION = 'The notes from last week'
const FILE = 'notes.pdf'
const BACK = { a: 'Ana is back after a restart', b: 'Bruno is back after a restart' }

module.exports = {
  order: 95,
  plan: [
    ['a', 'b'],
    ['a-again', 'b-again']
  ],
  timeout: 600000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.shot('1-signed-up')
      await h.createRoom(ROOM(h))
      // the first room brings the sidebar's reminder to save the 24 words
      await h.until(
        () =>
          document
            .querySelector('.side__update--nudge:not([hidden])')
            ?.textContent.includes('Save your 24 words'),
        'the reminder to save the words, with the first room'
      )
      h.check(true, 'the first room: the sidebar asks to save the 24 words')
      await h.shareInvite(ROOM(h))
      await h.shot('2-room')
      await h.untilFile('joined', 300000)
      await pair.online(h)

      await h.sendMessage(HELLO)
      await h.expectMessage(REPLY, 120000)
      await h.shot('3-messages')

      await kit.sendFiles(h, [h.fixtures.file('pdf')], CAPTION)
      h.check(true, `${FILE} is in the room with its caption`)
      h.signal('file-sent')
      await h.shot('4-file')
      await h.untilFile('b-saved', 240000)

      // A video call: Start video call, the lobby with the camera on
      await h.header('Start video call')
      await h.lobbyJoin({ camera: true })
      h.check(true, 'started a video call from the lobby')
      h.signal('calling')
      await media(h, BRUNO(h))
      await h.shot('5-call')
      h.signal('a-saw')
      await h.untilFile('b-saw', 180000)
      await h.leaveCall('End call for everyone')
      h.check(true, 'ended the call for everyone')
      await h.shot('6-call-ended')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await h.shot('1-signed-up')
      await h.joinRoom(await h.untilFile('invite', 300000), ROOM(h))
      h.check(true, 'joined the room by its invite')
      h.signal('joined')
      await pair.online(h)
      await h.shot('2-joined')

      await h.expectMessage(HELLO, 120000)
      await h.sendMessage(REPLY)
      await h.shot('3-messages')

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
      const saved = await save(h, CAPTION, FILE)
      h.check(
        sha256(saved) === sha256(h.fixtures.file('pdf')),
        `the saved ${FILE} is ana's, byte for byte (sha256)`
      )
      await h.shot('4-file')
      h.signal('b-saved')

      // Ana's call rings here: Join, the lobby with the camera on
      await h.untilFile('calling', 240000)
      await h.answerRing({ camera: true })
      h.check(true, "answered ana's ring with the camera on")
      await media(h, ANA(h))
      await h.shot('5-call')
      h.signal('b-saw')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        120000
      )
      h.check(true, 'the call ended for everyone')
    },

    async 'a-again'(h) {
      await reopened(h, 'a', 'b')
    },

    async 'b-again'(h) {
      await reopened(h, 'b', 'a')
    }
  }
}

// In the call: the other person's tile, their camera's frames moving on it, and their voice
// frames arriving
async function media(h, other) {
  await h.expect(
    (name) =>
      [...document.querySelectorAll('#pane-call .call__tile:not(.is-me) .call__name')].some((el) =>
        el.textContent.trim().startsWith(name)
      ),
    `${other.split(' ')[0]}'s tile is in the call`,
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
  h.check(
    first.lit > 0 && second.lit > 0,
    `${other.split(' ')[0]}'s camera moves on the tile (${first.size})`
  )
  const start = h.worker.counts.audio || 0
  await h.poll(() => (h.worker.counts.audio || 0) - start >= 50, 'voice frames', 90000)
  h.check(true, `${other.split(' ')[0]}'s voice frames arrive`)
}

// After quitting: Capy opens signed in, with the room, its messages and the file, and a message
// each way lands
async function reopened(h, me, other) {
  const view = await h.booted()
  h.check(view === 'main', 'Capy opens again signed in')
  await h.openRoom(ROOM(h))
  await h.expectMessage(HELLO)
  await h.expectMessage(REPLY)
  await h.expect(
    (name) =>
      [...document.querySelectorAll('#pane-chat .file-card .file-card__name')].some(
        (el) => el.textContent === name
      ),
    `${FILE} is still in the room`,
    { args: [FILE] }
  )
  await h.shot('7-reopened')
  await pair.online(h, 180000)
  h.signal(`${me}-back`)
  await h.untilFile(`${other}-back`, 180000)
  await h.sendMessage(BACK[me])
  await h.expectMessage(BACK[other], 120000)
  await h.shot('8-after-restart')
}

// Saves the file through its card's Save, as the window's download (the save dialog skipped:
// the harness gives the path). Resolves with the saved file's path
async function save(h, caption, name) {
  const dir = path.join(h.work, 'saved-' + h.role)
  fs.mkdirSync(dir, { recursive: true })
  const ses = h.win.webContents.session
  const done = new Promise((resolve, reject) => {
    ses.once('will-download', (event, item) => {
      const file = path.join(dir, item.getFilename())
      item.setSavePath(file)
      item.once('done', (e, state) =>
        state === 'completed' ? resolve(file) : reject(new Error(state))
      )
    })
  })
  await h.js(
    (text, file) =>
      [...document.querySelectorAll('#pane-chat .bubble--files[data-id]')]
        .find((el) => el.querySelector('.bubble__text')?.textContent.trim() === text)
        .querySelector('.file-card .file-card__save')
        .click(),
    caption,
    name
  )
  const file = await Promise.race([
    done,
    new Promise((resolve, reject) => setTimeout(() => reject(new Error('no download')), 60000))
  ])
  h.check(file.endsWith(name), `Save downloads ${name}`)
  return file
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}
