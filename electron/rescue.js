const LIMIT = 3
const WITHIN = 2 * 60 * 1000
const HANG_MS = 10 * 1000

function watch(win, opts) {
  const {
    onError,
    closing = () => false,
    ask = () => Promise.resolve(false),
    now = () => performance.now(),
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
      if (!reload || !alive() || closing() || !win.capyUnresponsive) return
      win.webContents.forcefullyCrashRenderer()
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
