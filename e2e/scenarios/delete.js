// Deleting: ana sends a text, a photo and a second photo. Bruno takes the second photo off his
// device ("Remove from this device": its blocks go) and brings it back from ana ("Download again").
// Ana deletes the text and the first photo from their More menu: both apps say "Message deleted",
// each message's secret leaves message-keys/ on both devices (shredded), the photo's blocks are
// cleared, and neither the text, the caption, the photo's bytes nor the secrets (as hex or as
// bytes) are in any file under either storage dir (Electron's own included: userData is the storage
// dir). Both restart and all of it holds.
const fs = require('fs')
const path = require('path')
const hcrypto = require('hypercore-crypto')
const pair = require('../lib/pair')

const ROOM = (h) => `Delete ${h.tag}`
const TEXT = (h) => `Erase this one ${h.tag} 9e3w7q`
const CAPTION = (h) => `A photo to erase ${h.tag}`
const KEEP = (h) => `A photo that stays ${h.tag}`
const COMPOSER = '#pane-chat form.composer'
const INPUT = COMPOSER + ' textarea.composer__input'

module.exports = {
  order: 25,
  plan: [
    ['a', 'b'],
    ['a-again', 'b-again']
  ],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()
      await install(h)
      const roomId = await roomIdOf(h)

      await h.sendMessage(TEXT(h))
      const text = await idOf(h, TEXT(h))
      const photo = await sendPhoto(h, 'png', CAPTION(h))
      const keep = await sendPhoto(h, 'jpeg', KEEP(h))
      const keysFile = await h.poll(() => keyFileOf(h.storage, roomId), 'my message-keys file')
      const keys = readKeys(keysFile)
      h.check(
        !!keys.keys[text] && !!keys.keys[photo] && !!keys.keys[keep],
        'each message has its own secret in message-keys/'
      )
      h.signal('sent', { roomId, text, photo, keep, keys: [keys.keys[text], keys.keys[photo]] })

      // Bruno can read all three, and took the kept photo off his device and back
      await h.untilFile('b-ready', 240000)

      await deleteFromMenu(h, TEXT(h))
      await deleteFromMenu(h, CAPTION(h))
      for (const [id, what] of [
        [text, 'the text'],
        [photo, 'the photo']
      ]) {
        await h.expect(
          (messageId) =>
            document
              .querySelector(`#pane-chat .bubble[data-id="${messageId}"] .bubble__gone`)
              ?.textContent.trim() === 'Message deleted',
          `${what} says "Message deleted" here`,
          { args: [id] }
        )
      }
      await shredded(h, roomId, [text, photo])
      await blocksCleared(h, roomId, photo)
      h.signal('deleted')
      await h.untilFile('b-checked', 240000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.focus()
      await install(h)
      const sent = JSON.parse(await h.untilFile('sent', 240000))
      const { text, photo, keep, keys } = sent
      const roomId = await roomIdOf(h) // each account has its own id for the room
      await h.expectMessage(TEXT(h), 120000)
      for (const caption of [CAPTION(h), KEEP(h)]) {
        await h.expect((words) => window.photoShown(words), `"${caption}" shows its photo`, {
          ms: 120000,
          args: [caption]
        })
      }
      const keysFile = await h.poll(() => keyFileOf(h.storage, roomId), 'my message-keys file')
      await h.poll(() => {
        const mine = readKeys(keysFile).keys
        return mine[text] === keys[0] && mine[photo] === keys[1]
      }, 'the same secrets in my message-keys/')
      h.check(true, "ana's secrets reached my message-keys/ (and only over the room's connections)")
      h.check(
        pair.filesHolding(h.storage, [Buffer.from(keys[0])]).length > 0,
        'the storage scan finds a secret while it is here (the scan works)'
      )

      // Free up space on this device, then Download again
      const before = await fileSpace(h, roomId, keep)
      h.check(before.blocks > 0, `the kept photo is on this device (${before.blocks} blocks)`)
      await menuItem(h, KEEP(h), 'Free up space on this device')
      await h.click('Free up space', { within: '.modal-dialog' })
      const removed = await h.waitMessage(
        'files-removed',
        (m) => m.messageId === keep,
        30000,
        'files-removed'
      )
      h.check(removed.blocks > 0, `Free up space clears ${removed.blocks} blocks`)
      await h.expect(
        (words) => {
          const note = window.bubbleOf(words)?.querySelector('.files__removed')
          return note && /Removed from this device/.test(note.textContent)
        },
        'the bubble says "Removed from this device"',
        { args: [KEEP(h)] }
      )
      const after = await fileSpace(h, roomId, keep)
      h.check(after.blocks === 0, `none of its blocks are left here (${after.blocks})`)
      await h.js(
        (words) => window.bubbleOf(words).querySelector('.files__removed .files__again').click(),
        KEEP(h)
      )
      await h.expect(
        (words) =>
          window.photoShown(words) && !window.bubbleOf(words).querySelector('.files__removed'),
        'Download again brings the photo back from ana',
        { ms: 60000, args: [KEEP(h)] }
      )
      const back = await fileSpace(h, roomId, keep)
      h.check(back.blocks > 0, `its blocks are back (${back.blocks})`)
      h.signal('b-ready')

      await h.untilFile('deleted', 240000)
      for (const [id, what] of [
        [text, 'the text'],
        [photo, 'the photo']
      ]) {
        await h.expect(
          (messageId) =>
            document
              .querySelector(`#pane-chat .bubble[data-id="${messageId}"] .bubble__gone`)
              ?.textContent.trim() === 'Message deleted',
          `${what} says "Message deleted" here too`,
          { ms: 60000, args: [id] }
        )
      }
      await shredded(h, roomId, [text, photo])
      await blocksCleared(h, roomId, photo)
      await h.expect((words) => window.photoShown(words), 'the photo that stays still shows', {
        args: [KEEP(h)]
      })
      h.signal('b-checked')
    },

    async 'a-again'(h) {
      await again(h)
      h.signal('a-again-done')
      await h.untilFile('b-again-done', 240000)
    },

    async 'b-again'(h) {
      await again(h)
      h.signal('b-again-done')
      await h.untilFile('a-again-done', 240000)
    }
  },

  // Once every app has quit: nothing of what was deleted is on either disk
  after(ctx) {
    const sent = path.join(ctx.shared, 'sent')
    if (!fs.existsSync(sent)) return
    const found = scan(ctx, JSON.parse(fs.readFileSync(sent, 'utf8')))
    for (const dir of ['a', 'b']) {
      const hits = found.filter((hit) => hit.file.startsWith(path.join(ctx.work, dir) + path.sep))
      if (hits.length > 0) {
        throw new Error(
          `${dir}'s storage still holds ${hits.map((hit) => hit.what + ' in ' + hit.file).join(', ')}`
        )
      }
      ctx.log(`PASS nothing deleted is in any file under ${dir}/, after the restarts`)
    }
  }
}

// After a restart: the scan of this person's storage, then the room as it was left
async function again(h) {
  const sent = JSON.parse(await h.untilFile('sent'))
  const hits = scan({ work: h.work, tag: h.tag }, sent, h.storage)
  h.check(
    hits.length === 0,
    'nothing deleted is in any file under my storage dir' +
      (hits.length ? ': ' + hits.map((hit) => hit.what + ' in ' + hit.file).join(', ') : '')
  )
  h.check((await h.booted()) === 'main', 'opens signed in')
  await h.roomOpen(ROOM(h), 60000)
  await h.focus()
  await install(h)
  for (const [id, what] of [
    [sent.text, 'the text'],
    [sent.photo, 'the photo']
  ]) {
    await h.expect(
      (messageId) =>
        document
          .querySelector(`#pane-chat .bubble[data-id="${messageId}"] .bubble__gone`)
          ?.textContent.trim() === 'Message deleted',
      `${what} still says "Message deleted"`,
      { ms: 60000, args: [id] }
    )
  }
  await h.expect((words) => window.photoShown(words), 'the photo that stays still shows', {
    ms: 60000,
    args: [KEEP(h)]
  })
  const roomId = await roomIdOf(h) // this account's id for the room
  await shredded(h, roomId, [sent.text, sent.photo])
  await blocksCleared(h, roomId, sent.photo)
}

// What must not be on disk once deleted: the text, the caption, a slice of the photo's bytes,
// and both secrets as hex and as bytes. Resolves with [{ file, what }]
function scan(ctx, sent, dir = null) {
  const tagged = { tag: ctx.tag }
  const needles = [
    ['the text', Buffer.from(TEXT(tagged))],
    ['the caption', Buffer.from(CAPTION(tagged))],
    ['the photo bytes', photoSlice()],
    ...sent.keys.flatMap((hex, i) => [
      [`secret ${i + 1} (hex)`, Buffer.from(hex)],
      [`secret ${i + 1} (bytes)`, Buffer.from(hex, 'hex')],
      [`secret ${i + 1}'s media key`, mediaKeyOf(Buffer.from(hex, 'hex'))]
    ])
  ]
  const dirs = dir ? [dir] : ['a', 'b'].map((who) => path.join(ctx.work, who))
  return dirs.flatMap((at) =>
    pair
      .filesHolding(
        at,
        needles.map(([, needle]) => needle)
      )
      .map(({ file, i }) => ({ file, what: needles[i][0] }))
  )
}

function photoSlice() {
  const data = fs.readFileSync(require('../fixtures/paths').file('png'))
  return data.subarray(data.length >> 1, (data.length >> 1) + 64)
}

// The Hypercore encryption key of a message's files (as shred.js derives it)
function mediaKeyOf(secret) {
  return hcrypto.hash([Buffer.from('capy/message-media'), secret])
}

// Both secrets are gone from message-keys/ here, and the messages are marked shredded
async function shredded(h, roomId, ids) {
  const file = await h.poll(() => keyFileOf(h.storage, roomId), 'my message-keys file')
  await h.poll(
    () => {
      const saved = readKeys(file)
      return ids.every((id) => !saved.keys[id] && saved.shredded.includes(id))
    },
    'the secrets to leave message-keys/',
    30000
  )
  h.check(true, 'their secrets are gone from message-keys/ (marked shredded)')
}

async function blocksCleared(h, roomId, id) {
  const space = await fileSpace(h, roomId, id)
  h.check(
    space.blocks === 0 && space.length > 0,
    `the photo's blocks are cleared (${space.blocks} of ${space.length} here)`
  )
}

// The worker's count of a message's file blocks on this device: { blocks, length }
async function fileSpace(h, roomId, messageId) {
  const from = h.worker.messages.length
  await h.js(
    (room, message) =>
      window.bridge.writeWorkerIPC(
        '/workers/main.js',
        JSON.stringify({ type: 'get-file-space', roomId: room, messageId: message })
      ),
    roomId,
    messageId
  )
  return await h.poll(
    () =>
      h.worker.messages
        .slice(from)
        .find((m) => m.type === 'file-space' && m.messageId === messageId),
    'the file-space answer',
    15000
  )
}

async function sendPhoto(h, fixture, caption) {
  const before = h.worker.messages.filter((m) => m.type === 'files-added').length
  await h.pick(h.fixtures.file(fixture))
  await h.until(
    () => document.querySelectorAll('.attach-tray__item').length === 1,
    'the photo in the tray'
  )
  await h.type(INPUT, caption)
  await h.js((sel) => document.querySelector(sel).requestSubmit(), COMPOSER)
  await h.expect((words) => window.photoShown(words), `my photo "${caption}" is in the room`, {
    ms: 60000,
    args: [caption]
  })
  const added = await h.poll(
    () => h.worker.messages.filter((m) => m.type === 'files-added')[before],
    'files-added'
  )
  return added.messageId
}

// The id of my message with this text, from the worker's messages
function idOf(h, text) {
  return h.poll(
    () =>
      h.worker.messages
        .filter((m) => m.type === 'messages' || m.type === 'messages-changed')
        .flatMap((m) => m.messages)
        .find((m) => m.text === text)?.id,
    `the id of "${text}"`
  )
}

async function roomIdOf(h) {
  const message = await h.waitMessage('rooms', (m) => m.rooms.some((r) => r.name === ROOM(h)))
  return message.rooms.find((r) => r.name === ROOM(h)).id
}

// Picks an item of a message's More menu (the hover toolbar's last button). As a person would,
// the bubble is scrolled into sight first: the toolbar shows only on a bubble in sight (a text
// above two photos is scrolled out of the list by the time ana deletes it)
async function menuItem(h, words, label) {
  await h.until(
    (text) => {
      const bubble = window.bubbleOf(text)
      if (!bubble) return false
      bubble.scrollIntoView({ block: 'center' })
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      const more = document.querySelector(
        '#pane-chat .bubble-actions:not([hidden]) [aria-label="More"]'
      )
      if (!more || more.hidden) return false
      more.click()
      return true
    },
    `the More button on "${words}"`,
    { args: [words] }
  )
  await h.click(label, { within: '.menu' })
}

async function deleteFromMenu(h, words) {
  await menuItem(h, words, 'Delete for everyone')
  await h.until(
    () => !!document.querySelector('.modal-dialog .modal__form--delete'),
    'the "Delete this message?" dialog'
  )
  await h.click('Delete for everyone', { within: '.modal-dialog' })
  await h.until(() => !document.querySelector('.modal-dialog'), 'the dialog to close')
}

// <storage>/…/message-keys/<identity>/<room id>.json
function keyFileOf(storage, roomId) {
  return (
    pair
      .filesUnder(storage)
      .find(
        (file) =>
          path.basename(file) === roomId + '.json' && file.split(path.sep).includes('message-keys')
      ) || null
  )
}

function readKeys(file) {
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
  return { keys: saved.keys || {}, shredded: saved.shredded || [] }
}

// Page helpers, as window.bubbleOf and window.photoShown
function install(h) {
  return h.js(`window.bubbleOf = ${bubbleOf}; window.photoShown = ${photoShown}; true`)
}

// In the page: the bubble whose text (or caption) is `text`
function bubbleOf(text) {
  return [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === text
  )
}

// In the page: the bubble with this caption shows its photo full size
function photoShown(caption) {
  const img = window.bubbleOf(caption)?.querySelector('.files-cell img')
  return !!img && img.naturalWidth > 0 && !img.classList.contains('is-preview')
}
