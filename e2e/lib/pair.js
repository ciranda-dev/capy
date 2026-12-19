// Helpers for scenarios where two people share one room (the message scenarios: actions,
// delete, files, gifs, voice-messages, clips). Required by the scenario itself, not part of
// `h`: const pair = require('../lib/pair')
const fs = require('fs')
const path = require('path')

// Ana signs up, creates the room, writes its invite and waits until Bruno is in it and
// online here
async function host(h, room, name = `Ana ${h.tag}`) {
  await h.signUp(name)
  await h.createRoom(room)
  await h.shareInvite(room)
  await h.untilFile('joined', 240000)
  await online(h)
}

// Bruno signs up, joins by the invite and says so; resolves once Ana is online here
async function guest(h, room, name = `Bruno ${h.tag}`) {
  await h.signUp(name, { look: 2 })
  await h.joinRoom(await h.untilFile('invite'), room)
  h.signal('joined')
  await online(h)
}

// Someone else in the open room is online here (presence connected)
function online(h, ms = 120000) {
  return h.waitMessage(
    'members',
    (m) => m.members.some((member) => !member.me && member.online),
    ms,
    'the other person online in the room'
  )
}

// A real mouse click (Chromium input events, so pointer capture and user activation work) at
// a fraction of the element's box; scrolls it into view first. Resolves with { x, y }
async function mouse(h, selector, { fx = 0.5, fy = 0.5, what } = {}) {
  const box = await h.until(
    (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      el.scrollIntoView({ block: 'center' })
      const r = el.getBoundingClientRect()
      return r.width > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null
    },
    what || `${selector} to click with the mouse`,
    { args: [selector] }
  )
  const x = Math.round(box.left + box.width * fx)
  const y = Math.round(box.top + box.height * fy)
  await h.focus() // a real pointer needs the front window (macOS)
  const contents = h.win.webContents
  contents.sendInputEvent({ type: 'mouseMove', x, y })
  contents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
  contents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
  return { x, y }
}

// Drops real files (by path) on the element, as dragging them from Finder does: DevTools'
// Input.dispatchDragEvent, dragEnter, dragOver then drop at the element's centre
async function drop(h, selector, paths) {
  const box = await h.until(
    (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
    },
    `${selector} to drop on`,
    { args: [selector] }
  )
  const dbg = h.win.webContents.debugger
  if (!dbg.isAttached()) dbg.attach('1.3')
  const data = { items: [], files: [].concat(paths), dragOperationsMask: 1 }
  const at = { x: Math.round(box.x), y: Math.round(box.y), data }
  await dbg.sendCommand('Input.dispatchDragEvent', { type: 'dragEnter', ...at })
  await dbg.sendCommand('Input.dispatchDragEvent', { type: 'dragOver', ...at })
  await dbg.sendCommand('Input.dispatchDragEvent', { type: 'drop', ...at })
}

// Every file under `dir` (recursively), for a look at what a storage dir keeps
function filesUnder(dir) {
  const out = []
  const walk = (at) => {
    let entries = []
    try {
      entries = fs.readdirSync(at, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(at, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) out.push(full)
    }
  }
  walk(dir)
  return out
}

// The files under `dir` that hold any of `needles` (Buffers), with which one: [{ file, i }]
function filesHolding(dir, needles) {
  const found = []
  for (const file of filesUnder(dir)) {
    let data = null
    try {
      data = fs.readFileSync(file)
    } catch {
      continue
    }
    needles.forEach((needle, i) => {
      if (needle.length > 0 && data.includes(needle)) found.push({ file, i })
    })
  }
  return found
}

module.exports = { host, guest, online, mouse, drop, filesUnder, filesHolding }
