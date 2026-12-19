// The main process's part of bug reports: its own uncaught errors, kept redacted in a short list the window reads and is told about as they happen ('app:error'), and the optional screenshot of Capy's window, never taken while a secure room is open. Nothing here sends anything: the window shows the report and the worker sends it. Uses Electron's process events, `webContents.capturePage()` and `nativeImage`.
const { ipcMain } = require('electron')
const { redact } = require('capy-worker/lib/redact')
const guard = require('./guard')

const MAX = 20 // errors kept
const SHOT_WIDTH = 1280 // a screenshot is at most this wide
const SHOT_BYTES = 900 * 1024 // and this big, as a JPEG

const errors = []
let getWindow = () => null
let isProtecting = () => false
let sendToAll = () => {}
let toLog = () => {} // the log on disk (log.js), from the first lines main runs

// The log on disk gets each error too, redacted the same way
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

// An uncaught error or rejection in this process: logged, kept, and told to the window. It doesn't quit the app. It is the
// process's last handler (main.js), so nothing in it may throw: a throw here would end the app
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

// The chat window as it is now, as a JPEG small enough for a report: { type, data }, or null
// while a secure room is open, or when there's no window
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
