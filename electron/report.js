const { ipcMain } = require('electron')
const { redact } = require('capy-worker/lib/redact')
const guard = require('./guard')

const MAX = 20
const SHOT_WIDTH = 1280
const SHOT_BYTES = 900 * 1024

const errors = []
let getWindow = () => null
let isProtecting = () => false
let sendToAll = () => {}
let toLog = () => {}

function useLog(write) {
  toLog = write
}

function init(opts) {
  getWindow = opts.getWindow
  isProtecting = opts.isProtecting
  sendToAll = opts.sendToAll
  ipcMain.handle('report:errors', (evt) => (guard.fromApp(evt) ? errors.slice() : []))
  ipcMain.handle('report:capture', (evt) => (guard.fromApp(evt) ? capture() : null))
}

function onError(err) {
  try {
    console.error('main:', err)
  } catch {}
  try {
    const entry = {
      source: 'main',
      at: Date.now(),
      message: redact(String(err?.message ?? err)).slice(0, 600),
      stack: typeof err?.stack === 'string' ? redact(err.stack).slice(0, 2000) : undefined
    }
    errors.push(entry)
    if (errors.length > MAX) errors.shift()
    toLog(
      'main error: ' +
        entry.message +
        (entry.stack ? ' | ' + entry.stack.split('\n').slice(1, 4).join(' | ') : '')
    )
    sendToAll('app:error', entry)
  } catch {}
}

async function capture() {
  const win = getWindow()
  if (!win || win.isDestroyed() || isProtecting()) return null
  let image = await win.webContents.capturePage()
  const { width } = image.getSize()
  if (width > SHOT_WIDTH) image = image.resize({ width: SHOT_WIDTH, quality: 'good' })
  for (const quality of [80, 65, 50, 35]) {
    const jpeg = image.toJPEG(quality)
    if (jpeg.length <= SHOT_BYTES) return { type: 'image/jpeg', data: jpeg.toString('base64') }
  }
  return null
}

module.exports = { init, onError, capture, useLog }
