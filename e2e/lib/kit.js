// More helpers, which a scenario requires itself (`require('../lib/kit')`) and calls with its
// `h`: asking the worker something and waiting for the answer, what the worker said of a
// room's messages and people, sending files from the composer, catching a Save, and looking
// for text or bytes in every file under a directory. See e2e/README.md
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const WORKER = '/workers/main.js'

// Writes `message` to the worker as the window would and resolves with the first message of
// `type` passing `pred` that comes after it (worker.messages from then on)
async function ask(h, message, type, pred = () => true, ms = 30000) {
  const from = h.worker.messages.length
  await h.js(
    (worker, text) => window.bridge.writeWorkerIPC(worker, text),
    WORKER,
    JSON.stringify(message)
  )
  return h.poll(
    () => h.worker.messages.slice(from).find((m) => m.type === type && pred(m)),
    `the worker's "${type}" answer to "${message.type}"`,
    ms
  )
}

// The newest worker message of `type` passing `pred`, or null
function latest(h, type, pred = () => true) {
  for (let i = h.worker.messages.length - 1; i >= 0; i--) {
    const m = h.worker.messages[i]
    if (m.type === type && pred(m)) return m
  }
  return null
}

// The id of the room called `name`, from the worker's `rooms`
async function roomIdOf(h, name, ms = 60000) {
  const message = await h.waitMessage(
    'rooms',
    (m) => m.rooms.some((room) => room.name === name),
    ms,
    `the room ${name} in the worker's list`
  )
  return message.rooms.find((room) => room.name === name).id
}

// The room's messages as the worker last told the window, by id: `messages` (new ones) and
// `messages-changed` (deleted, or readable once their key came), the later one winning
function messagesOf(h, roomId) {
  const byId = new Map()
  for (const m of h.worker.messages) {
    if ((m.type !== 'messages' && m.type !== 'messages-changed') || m.roomId !== roomId) continue
    for (const message of m.messages || []) byId.set(message.id, message)
  }
  return byId
}

// The room's members as the worker last told the window ([{ key, name, online, me, owner }])
function membersOf(h, roomId) {
  return latest(h, 'members', (m) => m.roomId === roomId)?.members || []
}

// How many of the room's other members are online now
function othersOnline(h, roomId) {
  return membersOf(h, roomId).filter((member) => !member.me && member.online).length
}

// Puts files in the composer's tray, with an optional caption, and sends them; resolves when
// the message is in the room (its bubble has an id)
async function sendFiles(h, paths, caption = '') {
  const before = await h.js(
    () => document.querySelectorAll('#pane-chat .bubble[data-id].bubble--files').length
  )
  await h.pick([].concat(paths))
  await h.until(
    (count) => document.querySelectorAll('#pane-chat .attach-tray__item').length === count,
    'the files in the tray',
    { args: [[].concat(paths).length] }
  )
  if (caption) await h.type('#pane-chat form.composer textarea.composer__input', caption)
  await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
  await h.until(
    (count) =>
      document.querySelectorAll('#pane-chat .bubble[data-id].bubble--files').length > count,
    'the files message in the room',
    { args: [before], ms: 120000 }
  )
}

// Downloads this window starts (a file's Save) go to `dir` instead of the save dialog;
// next() resolves with the path of the next one once it's complete
function catchDownloads(h, dir = path.join(h.work, 'downloads', h.role)) {
  fs.mkdirSync(dir, { recursive: true })
  const done = []
  const waiters = []
  const ses = h.win.webContents.session
  const onDownload = (event, item) => {
    const file = path.join(dir, item.getFilename())
    item.setSavePath(file)
    item.once('done', (evt, state) => {
      const result = { file, state }
      const waiter = waiters.shift()
      if (waiter) waiter(result)
      else done.push(result)
    })
  }
  ses.on('will-download', onDownload)
  return {
    next(ms = 60000) {
      if (done.length) return Promise.resolve(done.shift())
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          h.check(false, `a download (waited ${Math.round(ms / 1000)}s)`)
          const err = new Error('stopped at: a download')
          err.e2e = true
          reject(err)
        }, ms)
        waiters.push((result) => {
          clearTimeout(timer)
          resolve(result)
        })
      })
    },
    stop: () => ses.off('will-download', onDownload)
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

// Every regular file under `dir` (symbolic links aren't followed)
function filesUnder(dir) {
  const out = []
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...filesUnder(full))
    else if (entry.isFile()) out.push(full)
  }
  return out
}

// Where any of `needles` is in a file under `dir`: [{ file, needle }]. A string is looked for
// as UTF-8 and as UTF-16 (how Chromium's Local Storage keeps strings), a Buffer as is
function findOnDisk(dir, needles) {
  const forms = []
  for (const needle of [].concat(needles)) {
    if (Buffer.isBuffer(needle)) forms.push({ needle, bytes: needle })
    else {
      forms.push({ needle, bytes: Buffer.from(needle, 'utf8') })
      forms.push({ needle, bytes: Buffer.from(needle, 'utf16le') })
    }
  }
  const found = []
  for (const file of filesUnder(dir)) {
    let data
    try {
      data = fs.readFileSync(file)
    } catch {
      continue // gone while we looked (a lock, a temp file)
    }
    for (const { needle, bytes } of forms) {
      if (data.includes(bytes)) found.push({ file, needle: String(needle) })
    }
  }
  return found
}

module.exports = {
  ask,
  latest,
  roomIdOf,
  messagesOf,
  membersOf,
  othersOnline,
  sendFiles,
  catchDownloads,
  sha256,
  filesUnder,
  findOnDisk
}
