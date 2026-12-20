const { app, ipcMain, powerMonitor } = require('electron')
const fs = require('fs')
const path = require('path')
const guard = require('./guard')
const A = require('capy-worker/lib/autoupdate')

const LOOK_MS = 1000
const WINDOW_APPLY_MS = 15 * 1000
const STATUS = '{"type":"update-status"'
const TRANSFERS = '{"type":"file-transfers"'
const UPLOADS = '{"type":"uploads",'
const BACK_FILE = 'capy-auto-updated.json'
const MOVING = new Set(['queued', 'downloading', 'checking', 'uploading', 'sending'])

let ctx = null
let machine = null
let timer = null
let said = ''
let windowFacts = {}
let applyingNow = false
let fallback = null
let back = null
let uploads = 0
let fake = null
let chained = false
const transfers = new Map()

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
      sending: !!facts.sending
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
  powerMonitor.on('resume', () => {
    machine.resume()
    ctx.toWorker({ type: 'system-resume' })
  })
  timer = setInterval(look, LOOK_MS)
}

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
  const fromWindow = win && !win.isDestroyed() ? windowFacts : {}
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

function tell(force = false) {
  const view = viewNow()
  const key = JSON.stringify({ ...view, dueAt: view.dueAt && Math.round(view.dueAt / 60000) })
  if (!force && key === said) return
  said = key
  const win = ctx.getWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send('app:command', { type: 'auto-update', ...view })
  }
}

function viewNow() {
  const view = machine.view()
  return { ...view, dueAt: view.dueIn === null ? null : Date.now() + view.dueIn }
}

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
