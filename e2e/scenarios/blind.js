// Blind peers: a local blind peer (scripts/blind-peer.js) keeps the room while nobody is online. a
// and b chat and send each other a photo, and each app says the blind peer holds everything it was
// given (`get-blind-peers`: connected, mirrored === bytes) while nothing on screen shows its key. b
// leaves; a writes alone and sends a PDF, the blind peer takes it all, and a quits. b comes back
// with only the blind peer online: a's two messages arrive from it and, with the key box in the
// log, open there, with nobody else online. When a comes back, the PDF saves with the original's
// sha256. a also sends an 8 MB file while b is away, under the 10 MB the team's machines carry, so
// it's an ordinary file: the blind peer takes all of it, and b saves it whole from the blind peer
// alone, its sha256 the original's.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const kit = require('../lib/kit')

const ROOM = (h) => `Blind ${h.tag}`
const HELLO = 'Hello from Ana, the blind peer keeps this'
const HI = 'Hi Ana, Bruno here'
const ANA_PHOTO = "Ana's photo"
const BRUNO_PHOTO = "Bruno's photo"
const AWAY = 'while you were away'
const PDF = 'notes.pdf'
const EIGHT = 'dataset-8mb.bin' // an ordinary file, under 10 MB
const EIGHT_SIZE = 8e6

module.exports = {
  order: 50,
  plan: [['a', 'b'], ['b-again'], ['a-again', 'b-back']],
  timeout: 360000,
  speech: false,
  async before(ctx) {
    const peer = ctx.spawn('blind-peer', process.execPath, [
      'scripts/blind-peer.js',
      path.join(ctx.work, 'blind-peer')
    ])
    const [, key] = await ctx.line(peer, /Listening at (\S+)/, 60000)
    ctx.flags.push('--blind-peer-key', key)
    ctx.log('blind peer listening; the apps get --blind-peer-key')
  },
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      await h.sendMessage(HELLO)
      await h.shareInvite(ROOM(h))
      await h.expectMessage(HI, 180000)
      await kit.sendFiles(h, h.fixtures.file('png'), ANA_PHOTO)
      await photoShows(h, ANA_PHOTO, 'my photo shows')
      await photoShows(h, BRUNO_PHOTO, "bruno's photo shows here")
      await mirrored(h, 'the blind peer holds the room, both photos included')
      await keyHidden(h)
      h.signal('a-synced')

      // b quits: a is alone in the room, writes and sends a PDF
      await h.untilFile('b-leaving', 180000)
      await h.poll(() => kit.othersOnline(h, roomId) === 0, 'bruno to go offline', 60000)
      h.check(true, 'bruno is offline')
      const before = (await blindPeer(h)).bytes
      await h.sendMessage(AWAY)
      await kit.sendFiles(h, h.fixtures.file('pdf'))
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-chat .bubble[data-id] .file-card__name')].some(
            (el) => el.textContent.trim() === name
          ),
        'the PDF is in the room',
        { args: [PDF], ms: 60000 }
      )
      // 8 MB, an ordinary file, goes to the blind peer like the PDF
      const eight = path.join(h.work, EIGHT)
      fs.writeFileSync(eight, crypto.randomBytes(EIGHT_SIZE))
      await kit.sendFiles(h, eight)
      await fileCard(h, EIGHT, 'the 8 MB file is in the room, an ordinary file', 120000)
      const held = await mirrored(h, 'the blind peer holds what I wrote alone, the PDF too', before)
      h.check(
        held.bytes - before >= EIGHT_SIZE,
        `the blind peer was given the 8 MB file (${held.bytes - before} bytes more)`
      )
      const mine = [...kit.messagesOf(h, roomId).values()].filter((m) => m.mine)
      const away = mine.find((m) => m.text === AWAY)
      const pdf = mine.find((m) => m.files?.some((file) => file.name === PDF))
      const big = mine.find((m) => m.files?.some((file) => file.name === EIGHT))
      h.check(away && pdf && big, 'the three messages have ids')
      h.check(!big.files[0].big, 'the 8 MB file is not a big file')
      const hash = kit.sha256(eight)
      fs.rmSync(eight, { force: true }) // the work dir keeps the logs, not this
      // room ids are each device's own
      h.signal('away', { away: away.id, pdf: pdf.id, ordinary: big.id, hash })
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      await h.expectMessage(HELLO, 60000)
      await h.sendMessage(HI)
      await photoShows(h, ANA_PHOTO, "ana's photo shows here", 120000)
      await kit.sendFiles(h, h.fixtures.file('jpeg'), BRUNO_PHOTO)
      await photoShows(h, BRUNO_PHOTO, 'my photo shows')
      await h.untilFile('a-synced', 180000)
      await mirrored(h, 'the blind peer holds the room for me too')
      await keyHidden(h)
      h.signal('b-leaving')
    },

    // Only the blind peer is online: a quit before this step began
    async 'b-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      const roomId = await kit.roomIdOf(h, ROOM(h))
      const { away, pdf, ordinary, hash } = JSON.parse(await h.untilFile('away'))
      await h.poll(
        () => {
          const messages = kit.messagesOf(h, roomId)
          return messages.has(away) && messages.has(pdf) && messages.has(ordinary) && messages
        },
        "ana's messages to arrive from the blind peer",
        180000
      )
      h.check(true, "ana's messages came from the blind peer")
      await h.poll(async () => (await blindPeer(h)).connected, 'the blind peer to connect', 60000)
      h.check(true, 'the blind peer is connected')
      h.check(kit.othersOnline(h, roomId) === 0, 'nobody else is online')
      // The key box in the log opens them with no one else online
      await h.expectMessage(AWAY, 60000)
      await pdfCard(h, 'the PDF is here, from the blind peer alone')
      // The 8 MB file comes whole from the blind peer, nobody else online
      await fileCard(h, EIGHT, 'the 8 MB file is here, from the blind peer alone')
      const saved = await saveFile(h, EIGHT, 240000)
      h.check(kit.sha256(saved) === hash, 'the 8 MB file saved whole from the blind peer alone')
      h.check(kit.othersOnline(h, roomId) === 0, 'and still nobody else online')
    },

    async 'a-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      for (const text of [HELLO, HI, AWAY]) await h.expectMessage(text, 60000)
      await photoShows(h, BRUNO_PHOTO, "bruno's photo is still here")
      await h.untilFile('b-back-done', 240000)
    },

    async 'b-back'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      // a is back: its key reaches this device, and the messages open
      await h.expectMessage(AWAY, 180000)
      await pdfCard(h, 'the PDF opens')
      const saved = await saveFile(h, PDF)
      h.check(
        kit.sha256(saved) === kit.sha256(h.fixtures.file('pdf')),
        'its sha256 is the original'
      )
      await photoShows(h, ANA_PHOTO, "ana's photo is still here")
      h.signal('b-back-done')
    }
  }
}

// What the worker says of the blind peer, asked again
async function blindPeer(h) {
  const answer = await kit.ask(h, { type: 'get-blind-peers' }, 'blind-peers')
  return answer.peers[0] || { connected: false, bytes: 0, mirrored: -1 }
}

// The blind peer is connected and holds every byte this device gave it (more than `above`);
// resolves with what it says
async function mirrored(h, what, above = 0) {
  const peer = await h.poll(
    async () => {
      const peer = await blindPeer(h)
      return peer.connected && peer.bytes > above && peer.mirrored === peer.bytes && peer
    },
    what,
    180000,
    1000
  )
  h.check(true, `${what} (${peer.mirrored} of ${peer.bytes} bytes, ${peer.rooms} room)`)
  return peer
}

// The blind peer's key is nowhere on screen, in z32 or hex
async function keyHidden(h) {
  const flags = JSON.parse(process.env.CAPY_E2E_FLAGS || '[]')
  const key = flags[flags.indexOf('--blind-peer-key') + 1]
  const hex = Buffer.from(require('z32').decode(key)).toString('hex')
  const page = await h.js(() => document.body.innerText + '\n' + document.documentElement.outerHTML)
  h.check(!page.includes(key) && !page.includes(hex), 'nothing on screen shows the blind key')
}

// A photo message with this caption shows its photo, loaded from the blob server
function photoShows(h, caption, what, ms = 60000) {
  return h.expect(
    (text) =>
      [...document.querySelectorAll('#pane-chat .bubble[data-id].bubble--files')].some(
        (el) =>
          el.querySelector('.bubble__text')?.textContent.trim() === text &&
          [...el.querySelectorAll('img.files-cell__img')].some(
            (img) => !img.classList.contains('is-preview') && img.naturalWidth > 0
          )
      ),
    what,
    { args: [caption], ms }
  )
}

// A file's card with this name in the room
function fileCard(h, name, what, ms = 180000) {
  return h.expect(
    (file) =>
      [...document.querySelectorAll('#pane-chat .bubble[data-id] .file-card__name')].some(
        (el) => el.textContent.trim() === file
      ),
    what,
    { args: [name], ms }
  )
}

// The card's Save, once its file is all here: resolves with where the download went
async function saveFile(h, name, ms = 120000) {
  const downloads = kit.catchDownloads(h)
  try {
    await h.until(
      (file) => {
        const card = [...document.querySelectorAll('#pane-chat .file-card')].find(
          (el) => el.querySelector('.file-card__name')?.textContent.trim() === file
        )
        const save = card?.querySelector('button.file-card__save')
        if (!save || save.disabled) return false
        save.click()
        return true
      },
      `the Save button of ${name}`,
      { args: [name], ms: 60000 }
    )
    const saved = await downloads.next(ms)
    h.check(saved.state === 'completed', `${name} saved`)
    return saved.file
  } finally {
    downloads.stop()
  }
}

function pdfCard(h, what) {
  return h.expect(
    (name) =>
      [...document.querySelectorAll('#pane-chat .bubble[data-id] .file-card__name')].some(
        (el) => el.textContent.trim() === name
      ),
    what,
    { args: [PDF], ms: 120000 }
  )
}
