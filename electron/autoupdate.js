// The main process's part of the automatic restart after an update. The schedule is workers/lib/autoupdate.js's;
// this feeds it the worker's update-status and file-transfers and the window's facts (a call, a call ringing, a
// recording, the secure room, the window out of sight, idle time, sleep), and does what it says. The countdown goes
// to the window ('app:command' { type: 'auto-update' }); when it runs out the window runs Restart now itself, or
// main runs the same apply and relaunch when there is no window or it doesn't.
// Looks every second on the monotonic clock, so time asleep never counts. Never on Windows: the MSIX registers once
// the app has quit, and nothing reopens it.
const { app, ipcMain, powerMonitor } = require('electron')
const fs = require('fs')
const path = require('path')
const guard = require('./guard')
const A = require('capy-worker/lib/autoupdate')

const LOOK_MS = 1000
const WINDOW_APPLY_MS = 15 * 1000 // the window's Restart now starts within this, or main applies
const STATUS = '{"type":"update-status"'
const TRANSFERS = '{"type":"file-transfers"'
const UPLOADS = '{"type":"uploads",' // workers/lib/busy.js: uploads, room files, recordings
// The version a restart by itself went to: written before it, read and removed at the next launch,
// so the window says once "Updated to … while you were away"
const BACK_FILE = 'capy-auto-updated.json'
const MOVING = new Set(['queued', 'downloading', 'checking', 'uploading', 'sending'])

let ctx = null // { getWindow, isProtecting, closing, apply, afterUpdate, platform }
let machine = null
let timer = null
let said = ''
let windowFacts = {}
let applyingNow = false // an apply is running (Restart now or this)
let fallback = null
let back = null // { version } a restart by itself went to, read at launch
let uploads = 0 // what the worker is writing into its stores
let fake = null // the e2e's hook: { idle, hidden } in place of the computer's, and no real status
let chained = false // this launch's chain was applied (once)
const transfers = new Map() // room id -> whether one of its files moves

function make(opts = {}) {
  machine = new A.AutoUpdate({
    now: () => performance.now(),
    platform: ctx.platform,
    ...opts
  })
}

function init(opts) {
  ctx = opts
  make()
  back = readBack()
  ipcMain.on('app:auto-update-facts', (evt, facts) => {
    if (!guard.fromApp(evt) || !facts || typeof facts !== 'object') return
    windowFacts = {
      call: !!facts.call,
      ringing: !!facts.ringing,
      recording: !!facts.recording,
      sending: !!facts.sending // the composer has a send on its way
    }
    look()
  })
  ipcMain.handle('app:auto-update', (evt, action) => {
    if (!guard.fromApp(evt)) return null
    if (action === 'back') return back
    if (action === 'postpone') {
      const done = machine.postpone()
      tell(true)
      return done
    }
    return viewNow()
  })
  powerMonitor.on('suspend', () => machine.suspend())
  powerMonitor.on('resume', () => machine.resume())
  timer = setInterval(look, LOOK_MS)
}

// The main worker's frames, as main relays them
function onWorkerData(data) {
  if (!machine || data.length < 24 || data[0] !== 0x7b) return
  const head = data.subarray(0, 26).toString()
  if (head.startsWith(STATUS)) {
    if (fake) return
    let status = null
    try {
      status = JSON.parse(data.toString())
      machine.status(status)
    } catch {
      return
    }
    tell()
    // A launch right after an update, into a version that still isn't the newest, applies the newest as soon as
    // it is there (the worker's chain), while the window holds its splash. Once per launch; a failure opens the window,
    // whose card says why
    if (!chained && !ctx.closing() && A.chainDue(status, { platform: ctx.platform })) {
      chained = true
      run({ back: false })
    }
  } else if (head.startsWith(UPLOADS)) {
    try {
      uploads = Math.max(0, Number(JSON.parse(data.toString()).count) || 0)
    } catch {}
    look()
  } else if (head.startsWith(TRANSFERS)) {
    try {
      const { roomId, transfers: list } = JSON.parse(data.toString())
      const moving = Array.isArray(list) && list.some((one) => MOVING.has(one?.state))
      if (moving) transfers.set(roomId, true)
      else transfers.delete(roomId)
    } catch {}
  }
}

function hidden() {
  if (fake?.hidden !== undefined) return fake.hidden
  const win = ctx.getWindow()
  return !win || win.isDestroyed() || !win.isVisible() || win.isMinimized()
}

function idle() {
  if (fake?.idle !== undefined) return fake.idle
  return powerMonitor.getSystemIdleTime()
}

function look() {
  if (!machine) return
  const win = ctx.getWindow()
  const fromWindow = win && !win.isDestroyed() ? windowFacts : {} // a window gone took its call
  machine.see({
    ...fromWindow,
    secure: ctx.isProtecting(),
    transfer: transfers.size > 0 || uploads > 0 || !!fromWindow.sending,
    quitting: ctx.closing(),
    applying: applyingNow,
    hidden: hidden(),
    idle: idle()
  })
  const action = machine.tick()
  if (action === 'apply') run()
  tell()
}

// The window hears of each change, and of each second of a countdown
function tell(force = false) {
  const view = viewNow()
  // dueAt moves with time asleep: said again when it moved by a minute
  const key = JSON.stringify({ ...view, dueAt: view.dueAt && Math.round(view.dueAt / 60000) })
  if (!force && key === said) return
  said = key
  const win = ctx.getWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send('app:command', { type: 'auto-update', ...view })
  }
}

// The schedule, with dueAt: the wall time of the earliest moment it may count down, if the
// computer stays awake (Settings → About's next planned moment)
function viewNow() {
  const view = machine.view()
  return { ...view, dueAt: view.dueIn === null ? null : Date.now() + view.dueIn }
}

// The countdown ran out: the window's Restart now, else main's own. `back`: the next launch says
// once that it updated while you were away (not for the chain: you were there, on its splash)
function run({ back = true } = {}) {
  const win = ctx.getWindow()
  clearTimeout(fallback)
  if (back) writeBack(machine.version)
  if (win && !win.isDestroyed()) {
    win.webContents.send('app:command', { type: 'auto-update-apply' })
    fallback = setTimeout(() => {
      if (!applyingNow) applyHere()
    }, WINDOW_APPLY_MS)
    return
  }
  applyHere()
}

async function applyHere() {
  const result = await ctx.apply().catch(() => ({ ok: false }))
  if (result?.ok) return ctx.afterUpdate()
}

// main's pear:applyUpdate, whoever asked: the schedule waits, and starts again after a failure
function applying() {
  applyingNow = true
  clearTimeout(fallback)
  machine?.applying()
  tell()
}

function applied(result) {
  applyingNow = false
  if (result?.ok) return
  machine?.failed()
  tell()
}

// The e2e's hook (e2e/scenarios/update-auto.js): shorter times, its own status, idle time and window sight.
// Only code in this process reaches it
function test({ timings = {}, status, idle, hidden, came } = {}) {
  fake = { idle, hidden }
  if (came !== undefined) back = came
  applyingNow = false
  clearTimeout(fallback)
  make(timings)
  if (status) machine.status(status)
  said = ''
  tell()
}

function backFile() {
  return path.join(app.getPath('userData'), BACK_FILE)
}

function readBack() {
  try {
    const file = backFile()
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.rmSync(file, { force: true })
    return typeof saved?.version === 'string' ? { version: saved.version.slice(0, 40) } : null
  } catch {
    return null
  }
}

function writeBack(version) {
  if (!version) return
  try {
    fs.writeFileSync(backFile(), JSON.stringify({ version }))
  } catch {}
}

function setFake(next) {
  fake = { ...fake, ...next }
}

function close() {
  clearInterval(timer)
  clearTimeout(fallback)
}

module.exports = { init, onWorkerData, applying, applied, test, setFake, close, look }
