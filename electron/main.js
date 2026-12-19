const { app, BrowserWindow, dialog, ipcMain, screen, session } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')
const PearRuntime = require('pear-runtime')
const FramedStream = require('framed-stream')

const { isMac, isLinux, isWindows } = require('which-runtime')
const { command, flag, arg } = require('paparam')
const shell = require('./shell')
const screenShare = require('./screen')
const pdf = require('./pdf')
const roomFiles = require('./files')
const secure = require('./secure')
const contextMenu = require('./contextmenu')
const guard = require('./guard')
const keep = require('./keep')
const throttle = require('./throttle')
const attention = require('./attention')
const report = require('./report')
const diskLog = require('./log')
const guardian = require('./updates')
const autoUpdate = require('./autoupdate')
const installer = require('./install')
const { createReviver } = require('./revive')
const rescue = require('./rescue')
const snapPlugs = require('./snap')
const links = require('./link')
const lockstate = require('./lockstate')
const notices = require('./notices')
const pkg = require('../package.json')
const { name, productName, version, upgrade } = pkg

const protocol = name
const mainWorkerSpecifier = '/workers/main.js'
const WORKERS = new Set([mainWorkerSpecifier, '/workers/qvac.js', '/workers/pdf.js'])
// the only one a window may stop: one stuck on a hostile page is killed (call/pdf-worker.js)
const STOPPABLE = new Set(['/workers/pdf.js'])
const STOP_WAIT = 5 * 1000 // ms a stopped worker has to exit before the window hears it didn't
// Messages only main writes to the main worker; 'pin-reset' only the worker writes to main
const MAIN_ONLY = new Set([
  'blind-peers',
  'blind-relays',
  'feedback-key',
  'sealed',
  'call-limit',
  'pin-reset',
  'window-closed'
])
// The dev switch: the view's console shows whole worker messages, never the words (bus.js)
const logIpc = process.env.CAPY_LOG_IPC === '1'

const workers = new Map()
const workerExits = new Map()
let closing = false
let quitting = false // a quit is under way, whichever pass: the window may close now
let mainWindow = null // the chat window; the menu-bar popover is a window too
// The main worker comes back by itself after a crash (electron/revive.js), never during an update's apply
const reviver = createReviver()
let reviveTimer = null
let respawning = false
let applying = false
let mainBooted = false
let retrying = false
const BOOT_SLOW_MS = 45 * 1000
let bootTimer = null

const appName = productName ?? name

const cmd = command(
  appName,
  flag('--storage <dir>', 'pass custom storage to pear-runtime'),
  flag('--no-updates', 'start without OTA updates'),
  flag('--no-sandbox', 'start without Chromium sandbox').hide(),
  flag('--blind-peer-key|-b <blindPeerKey>', 'blind peer key').multiple(),
  flag('--blind-relay-key <blindRelayKey>', 'blind relay key').multiple(),
  flag('--feedback-key <feedbackKey>', 'feedback inbox key'),
  // the link Windows and Linux open Capy with: undeclared, it failed the parse and Capy quit at launch
  arg('[link]', 'a capy:// link the system opens Capy with')
)

cmd.parse(app.isPackaged ? process.argv.slice(1) : process.argv.slice(2))

const pearStore = cmd.flags.storage
// a snap or a flatpak is a read-only install its store updates: its worker never looks for an update
const storeInstall =
  isLinux &&
  app.isPackaged &&
  !process.env.APPIMAGE &&
  (!!process.env.SNAP || !!process.env.FLATPAK_ID || fs.existsSync('/.flatpak-info'))
const updates = cmd.flags.updates && !storeInstall
// They reach the main worker over its pipe, never in the spawn args
const blindPeers = [...(pkg.capy?.blindPeers || []), ...(cmd.flags.blindPeerKey || [])]
// the worker asks only these for a push, since one without a gateway drops it; null: any of them
const pushPeers = pkg.capy?.pushPeers || null
const blindRelays = [...(pkg.capy?.blindRelays || []), ...(cmd.flags.blindRelayKey || [])]
const feedbackKey = cmd.flags.feedbackKey || pkg.capy?.feedbackKey || ''
// set by e2e/lib/harness.js only
const e2eCallLimit = Number(process.env.CAPY_E2E_CALL_LIMIT) || 0
const e2eForceCall = process.env.CAPY_E2E_FORCE_CALL === '1' // and an app that ignores it

process.on('uncaughtException', report.onError)
process.on('unhandledRejection', report.onError)

if (pearStore) app.setPath('userData', pearStore)
// what a tester whose Capy won't start can find and send
const log = diskLog.createLog(path.join(app.getPath('userData'), 'logs'))
report.useLog(log.write)
log.write(
  `app start: Capy ${version} (${app.isPackaged ? 'packaged' : 'dev'}) on ${process.platform} ` +
    `${os.release()} ${process.arch}, Electron ${process.versions.electron}`
)
function diagnosticsText() {
  log.write('diagnostics copied')
  return diskLog.diagnostics(
    {
      version,
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      packaged: app.isPackaged
    },
    log.tail()
  )
}
// the windows belong to the desktop entry Capy writes, so the menu and the dock group them under it
if (isLinux && app.isPackaged && process.env.APPIMAGE) app.setDesktopName(installer.DESKTOP_FILE)
// a flatpak's and a snap's windows belong to the desktop entry the store installed
else if (isLinux && app.isPackaged && process.env.FLATPAK_ID) {
  app.setDesktopName(process.env.FLATPAK_ID + '.desktop')
} else if (isLinux && app.isPackaged && process.env.SNAP_INSTANCE_NAME) {
  app.setDesktopName(
    process.env.SNAP_INSTANCE_NAME + '_' + process.env.SNAP_INSTANCE_NAME + '.desktop'
  )
}
// Chromium's disk cache kept the blob server's responses in the clear, past their keys: Capy has no HTTP cache
app.commandLine.appendSwitch('disable-http-cache')

ipcMain.on('pkg', (evt) => {
  evt.returnValue = guard.fromApp(evt) ? pkg : null
})

function getAppPath() {
  if (!app.isPackaged) return null
  if (isLinux && process.env.APPIMAGE) return process.env.APPIMAGE
  if (isWindows) return process.execPath
  return path.join(process.resourcesPath, '..', '..')
}

function sendToAll(name, data) {
  for (const win of BrowserWindow.getAllWindows()) {
    // not the PDF window: a document's viewer is no part of the app and listens to nothing
    if (!win.isDestroyed() && !win.capyPdf) win.webContents.send(name, data)
  }
}

function storageDir() {
  const appPath = getAppPath()
  if (pearStore) return pearStore
  if (appPath === null) return path.join(os.tmpdir(), 'pear', appName)
  const isSnap = !!process.env.SNAP_USER_COMMON
  const linuxConfigHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return isMac
    ? path.join(os.homedir(), 'Library', 'Application Support', appName)
    : isLinux
      ? isSnap
        ? path.join(process.env.SNAP_USER_COMMON, appName)
        : path.join(linuxConfigHome, appName)
      : path.join(os.homedir(), 'AppData', 'Local', appName)
}

const extension = isLinux ? '.AppImage' : isMac ? '.app' : '.msix'

function getWorker(specifier) {
  if (workers.has(specifier)) return workers.get(specifier)
  const appPath = getAppPath()
  if (pearStore) console.log('pear store: ' + pearStore)
  const dir = storageDir()

  const worker = PearRuntime.run(require.resolve('..' + specifier), [
    updates,
    version,
    upgrade,
    productName + extension,
    dir,
    appPath
  ])
  const pipe = new FramedStream(worker)

  function sendWorkerStdout(data) {
    sendToAll('pear:worker:stdout:' + specifier, data)
  }
  function sendWorkerStderr(data) {
    sendToAll('pear:worker:stderr:' + specifier, data)
  }
  function sendWorkerIPC(data) {
    if (secure.isForMain(data) || lockstate.isForMain(data)) return
    sendToAll('pear:worker:ipc:' + specifier, data)
  }
  // While the app quits, a frame the renderer still sends is dropped instead of written after the end
  ipcMain.removeHandler('pear:worker:writeIPC:' + specifier) // the one its exit left (below)
  ipcMain.handle('pear:worker:writeIPC:' + specifier, (evt, data) => {
    if (closing || pipe.destroyed || !guard.fromApp(evt) || isMainOnly(data)) return false
    return pipe.write(data)
  })
  worker.on('error', (err) => console.error('worker [', specifier, ']:', err.message))
  pipe.on('error', (err) => console.error('worker pipe [', specifier, ']:', err.message))
  workers.set(specifier, pipe)
  workerExits.set(specifier, new Promise((resolve) => worker.once('exit', resolve)))
  log.write('worker ' + specifier + ' spawned' + (respawning ? ' again' : ''))
  const spawnedAt = Date.now()
  if (specifier === mainWorkerSpecifier) {
    worker.stderr.on('data', log.stderr)
    pipe.on('data', onBootFailed)
    clearTimeout(bootTimer)
    bootTimer = setTimeout(() => {
      if (!mainBooted) log.write(`worker has not booted after ${BOOT_SLOW_MS / 1000} s`)
    }, BOOT_SLOW_MS)
  }
  if (specifier === mainWorkerSpecifier && blindPeers.length) {
    pipe.write(JSON.stringify({ type: 'blind-peers', keys: blindPeers, push: pushPeers }))
  }
  if (specifier === mainWorkerSpecifier && blindRelays.length) {
    pipe.write(JSON.stringify({ type: 'blind-relays', keys: blindRelays }))
  }
  if (specifier === mainWorkerSpecifier && feedbackKey) {
    pipe.write(JSON.stringify({ type: 'feedback-key', key: feedbackKey }))
  }
  if (specifier === mainWorkerSpecifier && e2eCallLimit) {
    pipe.write(JSON.stringify({ type: 'call-limit', limit: e2eCallLimit, force: e2eForceCall }))
  }
  // the only HTTP a window may load
  if (specifier === mainWorkerSpecifier) pipe.on('data', onBlobServer)
  const reply = (message) => !pipe.destroyed && pipe.write(JSON.stringify(message))
  if (specifier === mainWorkerSpecifier) {
    pipe.on('data', (data) => secure.onWorkerData(data, { root: dir, reply }))
  }
  // Only each frame's first bytes are read, and nothing of them is logged
  if (specifier === mainWorkerSpecifier) {
    shell.workerSpawned()
    pipe.on('data', shell.onWorkerData)
  }
  if (specifier === mainWorkerSpecifier) guardian.watchBoot({ pipe, worker })
  // a worker started again that booted tells the window, which attaches to it again
  if (specifier === mainWorkerSpecifier) {
    clearTimeout(reviveTimer)
    reviveTimer = null
    const again = respawning
    reviver.spawned({ again })
    mainBooted = false
    const onBooted = (data) => {
      if (data.length > 200 || !data.toString().startsWith('{"type":"booted"')) return
      pipe.removeListener('data', onBooted)
      mainBooted = true
      clearTimeout(bootTimer)
      log.write('worker booted in ' + (Date.now() - spawnedAt) + ' ms')
      reviver.booted()
      if (again) tellWindow({ type: 'worker-restarted' })
    }
    pipe.on('data', onBooted)
    pipe.on('data', autoUpdate.onWorkerData)
  }
  pipe.on('data', sendWorkerIPC)
  worker.stdout.on('data', sendWorkerStdout)
  worker.stderr.on('data', sendWorkerStderr)
  worker.once('exit', (code) => {
    // a worker started again before this one's exit was heard keeps its own handler
    const current = workers.get(specifier) === pipe
    if (current) {
      ipcMain.removeHandler('pear:worker:writeIPC:' + specifier)
      ipcMain.handle('pear:worker:writeIPC:' + specifier, () => false)
    }
    pipe.removeListener('data', sendWorkerIPC)
    worker.stdout.removeListener('data', sendWorkerStdout)
    worker.stderr.removeListener('data', sendWorkerStderr)
    sendToAll('pear:worker:exit:' + specifier, code)
    if (current) {
      workers.delete(specifier)
      workerExits.delete(specifier)
    }
    const before = specifier === mainWorkerSpecifier && !mainBooted ? ' before it booted' : ''
    log.write(`worker ${specifier} exited with code ${code}${before}`)
    if (specifier === mainWorkerSpecifier) {
      worker.stderr.removeListener('data', log.stderr)
      clearTimeout(bootTimer)
      mainBooted = false
      if (!retrying) revive(code)
    }
  })
  return pipe
}

const BOOT_FAILED = '{"type":"boot-failed"'
function onBootFailed(data) {
  if (data.length > 2000 || !data.toString().startsWith(BOOT_FAILED)) return
  try {
    const { reason, message } = JSON.parse(data.toString())
    log.write(`worker could not start (${reason}): ${message}`)
  } catch {}
}

// the old process is gone by now, so the new one never opens the corestore while the old one holds it
function revive(code) {
  const next = reviver.exited(code, { quitting: closing || quitting, updating: applying })
  if (next.action === 'none') return
  console.error('worker [', mainWorkerSpecifier, '] exited (' + code + '):', next.action)
  if (next.action === 'give-up') {
    tellWindow({ type: 'worker-gave-up' })
    return
  }
  tellWindow({ type: 'worker-reconnecting', delay: next.delay, attempt: next.attempt })
  clearTimeout(reviveTimer)
  reviveTimer = setTimeout(respawn, next.delay)
}

function respawn() {
  reviveTimer = null
  if (closing || quitting || workers.has(mainWorkerSpecifier)) return
  respawning = true
  try {
    getWorker(mainWorkerSpecifier)
  } finally {
    respawning = false
  }
}

// Quit in two passes: every worker runs its goodbye handlers first; a stuck one is cut off after 5s
app.on('before-quit', (evt) => {
  quitting = true
  if (closing || workers.size === 0) return
  evt.preventDefault()
  closing = true
  guardian.quitting()
  // nobody sees the closing screen, so the icon goes at once, which says the quit took
  if (!isMac && (!mainWindow || !mainWindow.isVisible())) shell.destroy()
  sendToAll('app:closing')
  const exits = Promise.all([...workerExits.values(), sleep(1500)])
  for (const pipe of workers.values()) pipe.write('pear:shutdown')
  Promise.race([exits, sleep(5000)]).then(() => {
    for (const pipe of workers.values()) pipe.destroy()
    app.quit()
  })
})

function isMainOnly(data) {
  const text =
    typeof data === 'string'
      ? data
      : ArrayBuffer.isView(data)
        ? Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString()
        : ''
  // A quick look first: audio comes 50 times a second
  const main = ['blind-', 'feedback-key', 'sealed', 'call-limit', 'pin-reset', 'window-closed']
  if (!main.some((word) => text.includes(word))) {
    return false
  }
  try {
    return MAIN_ONLY.has(JSON.parse(text).type)
  } catch {
    return false
  }
}

const BLOB_SERVER = '{"type":"blob-server"'

function onBlobServer(data) {
  if (data.length > 200 || !data.toString().startsWith(BLOB_SERVER)) return
  try {
    guard.allowBlobServer(JSON.parse(data.toString()).origin)
  } catch {}
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// `inactive` shows it without taking the keyboard
function showWindow({ inactive = false } = {}) {
  if (!mainWindow) {
    createWindow().catch((err) => console.error('Failed to create window:', err))
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  if (inactive) {
    mainWindow.showInactive()
    return
  }
  mainWindow.show()
  mainWindow.focus()
}

const sight = throttle.init({ getWindow: () => mainWindow })
// never under Do not disturb
attention.init({ getWindow: () => mainWindow, dnd: () => shell.isDnd() })

// on macOS this does nothing: the Mac keeps the app when its window closes
const keeper = keep.create({
  enabled: () => shell.keepInTray(),
  tray: () => shell.hasTray(),
  quitting: () => closing || quitting,
  secureOpen: () => secure.isProtecting(),
  notify: (title, body) => shell.say(title, body),
  text: (english) => shell.t(english),
  store: {
    has: (key) => storeOf().has(key),
    mark: (key) => storeOf().mark(key)
  },
  inCall: () => sight.inCall()
})

function storeOf() {
  return keep.fileStore(app.getPath('userData'))
}

async function createWindow() {
  const area = screen.getPrimaryDisplay().workAreaSize
  const win = new BrowserWindow({
    width: Math.min(1200, Math.round(area.width * 0.9)),
    height: Math.min(840, Math.round(area.height * 0.9)),
    minWidth: 720,
    minHeight: 520,
    show: false,
    backgroundColor: '#0a0912',
    webPreferences: {
      preload: path.join(__dirname, '..', 'electron', 'preload.js'),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      webviewTag: false,
      additionalArguments: logIpc ? ['--capy-log-ipc'] : []
    }
  })
  mainWindow = win
  keeper.attach(win)
  sight.watch(win)
  rescue.watch(win, {
    onError: report.onError,
    closing: () => closing || quitting,
    ask: askHung
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.on('did-finish-load', () => log.write('window loaded'))
  win.on('closed', () => {
    mainWindow = null
    // Its page never said Stop: the worker ends a call recording it held
    const pipe = workers.get(mainWorkerSpecifier)
    if (pipe && !pipe.destroyed) pipe.write(JSON.stringify({ type: 'window-closed' }))
    // The hidden popover keeps 'window-all-closed' from firing
    if (!isMac) app.quit()
  })

  const devServerUrl = app.isPackaged ? null : process.env.PEAR_DEV_SERVER_URL

  if (devServerUrl) {
    await win.loadURL(devServerUrl)
    win.webContents.openDevTools()
    return
  }

  await win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'))
}

async function askHung(win) {
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: shell.t('Capy’s window isn’t answering.'),
    detail: shell.t(
      'You can wait for it, or load it again. Loading it again ends a call you’re in; your rooms and messages stay as they are.'
    ),
    buttons: [shell.t('Wait'), shell.t('Reload')],
    defaultId: 0,
    cancelId: 0
  })
  return response === 1
}

// The window never waits on a promise that doesn't settle
const APPLY_WAIT = 6 * 60 * 1000 // longer than the worker's own limit (an MSIX install)
ipcMain.handle('pear:applyUpdate', (evt) => {
  if (!guard.fromApp(evt)) return false
  return applyUpdate()
})
// The one apply, for Restart now and for the update that restarts by itself
let applyRun = null
function applyUpdate() {
  if (applyRun) return applyRun
  autoUpdate.applying()
  applyRun = askApply().then((result) => {
    applyRun = null
    autoUpdate.applied(result)
    return result
  })
  return applyRun
}
function askApply() {
  const pipe = getWorker(mainWorkerSpecifier)
  applying = true // an exit is no crash to come back from

  return new Promise((resolve) => {
    const timer = setTimeout(() => done({ ok: false, reason: 'timeout' }), APPLY_WAIT)
    function done(result) {
      if (!result.ok) applying = false
      clearTimeout(timer)
      pipe.removeListener('data', onData)
      pipe.removeListener('close', onClose)
      resolve(result)
    }
    function onData(data) {
      if (data.length > 2000) return
      const message = data.toString()
      if (message === 'pear:updateApplied') return done({ ok: true })
      if (!message.startsWith('{"type":"update-failed"')) return
      try {
        const { reason, message: text, retryAt, min } = JSON.parse(message)
        done({ ok: false, reason, message: text, retryAt, ...(typeof min === 'string' && { min }) })
      } catch {}
    }
    function onClose() {
      done({ ok: false, reason: 'worker' })
    }
    pipe.on('data', onData)
    pipe.on('close', onClose)
    pipe.write('pear:applyUpdate')
  })
}
// a window opened again finds the worker running: 'running' tells it to ask for what it said at boot
ipcMain.handle('pear:startWorker', (evt, filename) => {
  if (!guard.fromApp(evt) || !WORKERS.has(filename)) return false
  const running = workers.has(filename)
  getWorker(filename)
  if (filename === mainWorkerSpecifier) {
    log.write(running ? 'window attached to the running worker' : 'window started the worker')
  }
  return running ? 'running' : true
})
// its process is ended, not asked to stop, since one stuck on a hostile page can't answer
ipcMain.handle('pear:stopWorker', (evt, filename) => {
  if (!guard.fromApp(evt) || !STOPPABLE.has(filename)) return false
  const pipe = workers.get(filename)
  if (!pipe) return false
  const exit = workerExits.get(filename)
  pipe.destroy()
  log.write('worker ' + filename + ' stopped by the window')
  return Promise.race([exit.then(() => true), sleep(STOP_WAIT).then(() => false)])
})
// One that booted is left as it is; one that never did is stopped, and a new one starts once it is gone
ipcMain.handle('pear:restartWorker', async (evt) => {
  if (!guard.fromApp(evt) || closing || quitting || retrying) return false
  reviver.reset()
  if (workers.has(mainWorkerSpecifier) && mainBooted) return 'running'
  log.write('try again: the worker starts again')
  retrying = true
  try {
    const exit = workerExits.get(mainWorkerSpecifier)
    if (exit) {
      workers.get(mainWorkerSpecifier).destroy()
      await Promise.race([exit, sleep(RETRY_WAIT)])
    }
    clearTimeout(reviveTimer)
    reviveTimer = null
    if (closing || quitting || workers.has(mainWorkerSpecifier)) return false
    getWorker(mainWorkerSpecifier)
    return true
  } finally {
    retrying = false
  }
})
const RETRY_WAIT = 15 * 1000 // ms a stopped worker gets to let go of the store
ipcMain.handle('app:keep-info', (evt) =>
  guard.fromApp(evt) ? { keeps: keeper.keeps, tray: keeper.trayUsable() } : null
)
ipcMain.handle('app:snap-access', (evt) =>
  guard.fromApp(evt) ? snapPlugs.access({ packaged: app.isPackaged }) : null
)
ipcMain.handle('app:afterUpdate', (evt) => {
  if (!guard.fromApp(evt)) return
  afterUpdate()
})
// Windows: the MSIX registers once the app has quit, so nothing relaunches it
function afterUpdate() {
  if (!isWindows) relaunch()
  app.quit()
}

function tellWindow(cmd) {
  const win = mainWindow
  if (win && !win.isDestroyed()) win.webContents.send('app:command', cmd)
}

function relaunch() {
  if (isLinux && process.env.APPIMAGE) {
    app.relaunch({
      execPath: process.env.APPIMAGE,
      args: [
        '--appimage-extract-and-run',
        ...process.argv.slice(1).filter((arg) => arg !== '--appimage-extract-and-run')
      ]
    })
  } else {
    app.relaunch()
  }
}

// Never written to the log: an invite is a way into its room, or an account
const linkInbox = links.createInbox(protocol)
function handleDeepLink(url) {
  const link = links.linkOf(url, protocol)
  if (!link) return
  console.log('deep link')
  linkInbox.put(link)
  if (!app.isReady()) return
  showWindow()
  tellWindow({ type: 'invite-link' })
}
// While locked nothing is handed over: the link waits for the unlock
ipcMain.handle('app:take-link', (evt, kind) => {
  if (!guard.fromApp(evt) || shell.isLocked()) return null
  return linkInbox.take(kind)
})

app.setAsDefaultProtocolClient(protocol)

app.on('open-url', (evt, url) => {
  evt.preventDefault()
  handleDeepLink(url)
})

if (typeof cmd.args.link === 'string') handleDeepLink(cmd.args.link)

const lock = app.requestSingleInstanceLock()

if (!lock) {
  app.quit()
} else {
  app.on('second-instance', (evt, args) => {
    const url = links.linkIn(args, protocol)
    if (url) handleDeepLink(url)
    if (!isMac) showWindow()
  })

  app.whenReady().then(async () => {
    const guardContext = {
      dir: storageDir(),
      version,
      appPath: getAppPath(),
      name: productName + extension,
      relaunch,
      quit: () => app.quit(),
      closing: () => closing
    }
    if (await guardian.launch(guardContext).catch(report.onError)) return
    // not with --no-updates or --storage: tests and second instances run so
    if (updates && !pearStore && (await installer.launch(guardContext).catch(report.onError))) {
      app.quit()
      return
    }
    if (updates && (await guardian.offerMove().catch(report.onError))) return
    guardian.init()
    guard.init({
      getWindows: () => BrowserWindow.getAllWindows(),
      devServerUrl: process.env.PEAR_DEV_SERVER_URL
    })
    noDiskCopies(session.defaultSession)
    if (isMac && !app.isPackaged) app.dock.setIcon(path.join(__dirname, '..', 'build', 'icon.png'))

    createWindow().catch((err) => {
      console.error('Failed to create window:', err)
      app.quit()
    })
    // one that throws is in the error log, never the end of the ones after it
    const start = (fn) => {
      try {
        fn()
      } catch (err) {
        report.onError(err)
      }
    }
    start(() =>
      report.init({ getWindow: () => mainWindow, isProtecting: secure.isProtecting, sendToAll })
    )
    start(() =>
      shell.init({ getWindow: () => mainWindow, showWindow, log, diagnostics: diagnosticsText })
    )
    start(() =>
      secure.init({
        getWindow: () => mainWindow,
        onChange: (on, room) => shell.setSecure(on, room)
      })
    )
    start(() =>
      autoUpdate.init({
        getWindow: () => mainWindow,
        isProtecting: secure.isProtecting,
        closing: () => closing || quitting,
        apply: applyUpdate,
        afterUpdate,
        platform: process.platform
      })
    )
    start(() => contextMenu.init({ isProtecting: secure.isProtecting }))
    start(() =>
      screenShare.init({ getWindow: () => mainWindow, isProtecting: secure.isProtecting })
    )
    start(() => pdf.init({ getWindow: () => mainWindow, isProtecting: secure.isProtecting }))
    start(() => roomFiles.init({ getWindow: () => mainWindow, isProtecting: secure.isProtecting }))
    start(() => notices.init({ getWindow: () => mainWindow }))

    app.on('activate', () => {
      if (!mainWindow) {
        createWindow().catch((err) => {
          console.error('Failed to create window:', err)
        })
      }
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}

function noDiskCopies(ses) {
  ses.clearCache().catch((err) => console.error('Could not clear the cache:', err))
}
