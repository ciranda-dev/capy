// The chat window's page, kept alive. Its renderer process can die under it (out of memory, a
// GPU fault, the system killing it) and Electron then leaves the window blank for good; or its
// page can hang, and the window stops answering. Neither may leave a dead screen: a page that
// died loads again (the worker never stopped, so the window attaches to it as after View →
// Reload), at most LIMIT times in WITHIN ms so a page that dies as it loads doesn't loop; and a
// page that hangs for HANG_MS asks, in the system's own dialog, whether to wait or reload it.
// Both go to the error log (report.js). The Electron APIs: webContents 'render-process-gone',
// 'unresponsive' and 'responsive', forcefullyCrashRenderer() and reload()
const LIMIT = 3
const WITHIN = 2 * 60 * 1000
const HANG_MS = 10 * 1000

// win: the chat window. opts: { onError(err), closing() (a quit is under way: let it go),
// ask(win) → Promise<boolean> (true: reload), now(), setTimer, clearTimer }
function watch(win, opts) {
  const {
    onError,
    closing = () => false,
    ask = () => Promise.resolve(false),
    now = Date.now,
    setTimer = setTimeout,
    clearTimer = clearTimeout
  } = opts
  const deaths = []
  let hang = null
  let asking = false

  const alive = () => !win.isDestroyed() && !win.webContents.isDestroyed()

  win.webContents.on('render-process-gone', (evt, details = {}) => {
    clearTimer(hang)
    hang = null
    if (closing() || details.reason === 'clean-exit') return
    const at = now()
    while (deaths.length && at - deaths[0] > WITHIN) deaths.shift()
    const again = deaths.length < LIMIT
    onError(
      new Error(
        `The window's page stopped (${details.reason}, ${details.exitCode})` +
          (again ? ': loading it again' : ': too often, so it stays as it is')
      )
    )
    if (!again) return
    deaths.push(at)
    setTimer(() => {
      if (alive() && !closing()) win.webContents.reload()
    }, 300)
  })

  win.webContents.on('unresponsive', () => {
    if (hang || asking || closing()) return
    hang = setTimer(async () => {
      hang = null
      if (!alive() || closing()) return
      onError(new Error(`The window's page did not answer for ${HANG_MS / 1000} s`))
      asking = true
      let reload = false
      try {
        reload = await ask(win)
      } catch (err) {
        onError(err)
      }
      asking = false
      // a page that answered meanwhile is left alone
      if (!reload || !alive() || closing() || !win.capyUnresponsive) return
      win.webContents.forcefullyCrashRenderer() // 'render-process-gone' then loads it again
    }, HANG_MS)
    win.capyUnresponsive = true
  })

  win.webContents.on('responsive', () => {
    win.capyUnresponsive = false
    clearTimer(hang)
    hang = null
  })
}

module.exports = { watch, LIMIT, WITHIN, HANG_MS }
