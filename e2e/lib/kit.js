const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const WORKER = '/workers/main.js'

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

function latest(h, type, pred = () => true) {
  for (let i = h.worker.messages.length - 1; i >= 0; i--) {
    const m = h.worker.messages[i]
    if (m.type === type && pred(m)) return m
  }
  return null
}

async function roomIdOf(h, name, ms = 60000) {
  const message = await h.waitMessage(
    'rooms',
    (m) => m.rooms.some((room) => room.name === name),
    ms,
    `the room ${name} in the worker's list`
  )
  return message.rooms.find((room) => room.name === name).id
}

function messagesOf(h, roomId) {
  const byId = new Map()
  for (const m of h.worker.messages) {
    if ((m.type !== 'messages' && m.type !== 'messages-changed') || m.roomId !== roomId) continue
    for (const message of m.messages || []) byId.set(message.id, message)
  }
  return byId
}

function membersOf(h, roomId) {
  return latest(h, 'members', (m) => m.roomId === roomId)?.members || []
}

function othersOnline(h, roomId) {
  return membersOf(h, roomId).filter((member) => !member.me && member.online).length
}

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
      continue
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
