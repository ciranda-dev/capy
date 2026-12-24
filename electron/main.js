const { app, BrowserWindow, dialog, ipcMain, screen, session } = require('electron')
const os = require('os')
const path = require('path')
const { pathToFileURL } = require('url')
const PearRuntime = require('pear-runtime')
const FramedStream = require('framed-stream')

const { isMac, isLinux, isWindows } = require('which-runtime')
const { command, flag, arg } = require('paparam')
const shell = require('./shell')
const screenShare = require('./screen')
const ink = require('./ink')
const pdf = require('./pdf')
const roomFiles = require('./files')
const secure = require('./secure')
const contextMenu = require('./contextmenu')
const guard = require('./guard')
const { extensionEntry } = require('./extension')
const keep = require('./keep')
const throttle = require('./throttle')
const attention = require('./attention')
const float = require('./float')
const awake = require('./awake')
const callKeys = require('./callkeys')
const media = require('./media')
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
const mcp = require('./mcp')
const pkg = require('../package.json')
const { name, productName, version, upgrade } = pkg

const protocol = name
const mainWorkerSpecifier = '/workers/main.js'
const WORKERS = new Set([mainWorkerSpecifier, '/workers/qvac.js', '/workers/pdf.js'])
const STOPPABLE = new Set(['/workers/pdf.js'])
const STOP_WAIT = 5 * 1000
const MAIN_ONLY = new Set([
  'blind-peers',
  'blind-relays',
  'feedback-key',
  'sealed',
  'call-limit',
  'pin-reset',
  'window-closed'
])
const logIpc = process.env.CAPY_LOG_IPC === '1'

const workers = new Map()
const workerExits = new Map()
let closing = false
let quitting = false
let mainWindow = null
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
  flag('--mcp', 'serve the rooms you share with AI tools, over stdin and stdout'),
  arg('[link]', 'a capy:// link the system opens Capy with')
)

cmd.parse(app.isPackaged ? process.argv.slice(1) : process.argv.slice(2))

// a package's copy is not the AppImage, snap or flatpak app that started it: its worker, data folder,
// relaunch and MCP command must not take it for one
if (isLinux && installer.fromPackage()) {
  for (const key of installer.inherited()) delete process.env[key]
}
const pearStore = cmd.flags.storage
const storeInstall = isLinux && app.isPackaged && installer.updatedElsewhere()
const updates = cmd.flags.updates && !storeInstall
const blindPeers = [...(pkg.capy?.blindPeers || []), ...(cmd.flags.blindPeerKey || [])]
const pushPeers = pkg.capy?.pushPeers || null
// a watch's push goes only through these, whose push gateway is the watch's
const watchPeers = pkg.capy?.watchPeers || []
const blindRelays = [...(pkg.capy?.blindRelays || []), ...(cmd.flags.blindRelayKey || [])]
const feedbackKey = cmd.flags.feedbackKey || pkg.capy?.feedbackKey || ''
const e2eCallLimit = Number(process.env.CAPY_E2E_CALL_LIMIT) || 0
const e2eForceCall = process.env.CAPY_E2E_FORCE_CALL === '1'

process.on('uncaughtException', report.onError)
process.on('unhandledRejection', report.onError)

if (pearStore) app.setPath('userData', pearStore)
const log = diskLog.createLog(path.join(app.getPath('userData'), 'logs'))
report.useLog(log.write)
// an AI tool's `--mcp` is no start of Capy
if (!cmd.flags.mcp) {
  log.write(
    `app start: Capy ${version} (${app.isPackaged ? 'packaged' : 'dev'}) on ${process.platform} ` +
      `${os.release()} ${process.arch}, Electron ${process.versions.electron}`
  )
}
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
if (isLinux && app.isPackaged && (process.env.APPIMAGE || installer.fromPackage())) {
  app.setDesktopName(installer.DESKTOP_FILE)
} else if (isLinux && app.isPackaged && process.env.FLATPAK_ID) {
  app.setDesktopName(process.env.FLATPAK_ID + '.desktop')
} else if (isLinux && app.isPackaged && process.env.SNAP_INSTANCE_NAME) {
  app.setDesktopName(
    process.env.SNAP_INSTANCE_NAME + '_' + process.env.SNAP_INSTANCE_NAME + '.desktop'
  )
}
app.commandLine.appendSwitch('disable-http-cache')
// the mute keys of a call: on Wayland only the desktop's portal can hand them out
if (isLinux) {
  const features = app.commandLine.getSwitchValue('enable-features')
  app.commandLine.appendSwitch(
    'enable-features',
    [features, 'GlobalShortcutsPortal'].filter(Boolean).join(',')
  )
}

ipcMain.on('pkg', (evt) => {
  evt.returnValue = guard.fromApp(evt) ? pkg : null
})

let extensionUi = null
ipcMain.handle('app:extension', (evt) =>
  guard.fromApp(evt) && extensionUi ? pathToFileURL(extensionUi).href : null
)

function getAppPath() {
  if (!app.isPackaged) return null
  if (isLinux) return installer.appPath()
  if (isWindows) return process.execPath
  return path.join(process.resourcesPath, '..', '..')
}

function sendToAll(name, data) {
  for (const win of BrowserWindow.getAllWindows()) {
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
  ipcMain.removeHandler('pear:worker:writeIPC:' + specifier)
  ipcMain.handle('pear:worker:writeIPC:' + specifier, (evt, data) => {
    if (closing || pipe.destroyed || !guard.fromApp(evt) || isMainOnly(data)) return false
    return pipe.write(data)
  })
  worker.on('error', (err) => console.error('worker [', specifier, ']:', err.message))
  pipe.on('error', (err) => console.error('worker pipe [', specifier, ']:', err.message))
  workers.set(specifier, pipe)
  workerExits.set(specifier, new Promise((resolve) => worker.once('exit', resolve)))
  log.write('worker ' + specifier + ' spawned' + (respawning ? ' again' : ''))
  const spawnedAt = performance.now()
  if (specifier === mainWorkerSpecifier) {
    worker.stderr.on('data', log.stderr)
    pipe.on('data', onBootFailed)
    clearTimeout(bootTimer)
    bootTimer = setTimeout(() => {
      if (!mainBooted) log.write(`worker has not booted after ${BOOT_SLOW_MS / 1000} s`)
    }, BOOT_SLOW_MS)
  }
  if (specifier === mainWorkerSpecifier && blindPeers.length) {
    pipe.write(
      JSON.stringify({ type: 'blind-peers', keys: blindPeers, push: pushPeers, watch: watchPeers })
    )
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
  if (specifier === mainWorkerSpecifier) pipe.on('data', onBlobServer)
  const reply = (message) => !pipe.destroyed && pipe.write(JSON.stringify(message))
  if (specifier === mainWorkerSpecifier) {
    pipe.on('data', (data) => secure.onWorkerData(data, { root: dir, reply }))
  }
  if (specifier === mainWorkerSpecifier) {
    shell.workerSpawned()
    pipe.on('data', shell.onWorkerData)
  }
  if (specifier === mainWorkerSpecifier) guardian.watchBoot({ pipe, worker })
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
      log.write('worker booted in ' + Math.round(performance.now() - spawnedAt) + ' ms')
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

// respawn only after the old process exits, so two workers never hold the same corestore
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

app.on('before-quit', (evt) => {
  quitting = true
  if (closing || workers.size === 0) return
  evt.preventDefault()
  closing = true
  guardian.quitting()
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

function showWindow({ inactive = false } = {}) {
  if (closing || quitting) return
  if (!mainWindow) {
    createWindow({ inactive }).catch((err) => console.error('Failed to create window:', err))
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
attention.init({ getWindow: () => mainWindow, dnd: () => shell.isDnd() })
const floating = float.init({ getWindow: () => mainWindow })
const awakeCall = awake.init()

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

async function createWindow({ inactive = false } = {}) {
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
  floating.watch(win)
  awakeCall.watch(win)
  rescue.watch(win, {
    onError: report.onError,
    closing: () => closing || quitting,
    ask: askHung
  })
  win.once('ready-to-show', () => (inactive ? win.showInactive() : win.show()))
  win.webContents.on('did-finish-load', () => log.write('window loaded'))
  win.on('closed', () => {
    mainWindow = null
    const pipe = workers.get(mainWorkerSpecifier)
    if (pipe && !pipe.destroyed) pipe.write(JSON.stringify({ type: 'window-closed' }))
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

const APPLY_WAIT = 6 * 60 * 1000
ipcMain.handle('pear:applyUpdate', (evt) => {
  if (!guard.fromApp(evt)) return false
  return applyUpdate()
})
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
  applying = true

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
ipcMain.handle('pear:startWorker', (evt, filename) => {
  if (!guard.fromApp(evt) || !WORKERS.has(filename)) return false
  const running = workers.has(filename)
  getWorker(filename)
  if (filename === mainWorkerSpecifier) {
    log.write(running ? 'window attached to the running worker' : 'window started the worker')
  }
  return running ? 'running' : true
})
ipcMain.handle('pear:stopWorker', (evt, filename) => {
  if (!guard.fromApp(evt) || !STOPPABLE.has(filename)) return false
  const pipe = workers.get(filename)
  if (!pipe) return false
  const exit = workerExits.get(filename)
  pipe.destroy()
  log.write('worker ' + filename + ' stopped by the window')
  return Promise.race([exit.then(() => true), sleep(STOP_WAIT).then(() => false)])
})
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
const RETRY_WAIT = 15 * 1000
ipcMain.handle('app:keep-info', (evt) =>
  guard.fromApp(evt) ? { keeps: keeper.keeps, tray: keeper.trayUsable() } : null
)
ipcMain.handle('app:mcp-command', (evt) =>
  guard.fromApp(evt)
    ? mcp.commandOf({
        execPath: process.execPath,
        packaged: app.isPackaged,
        windowsStore: !!process.windowsStore,
        appDir: path.join(__dirname, '..'),
        storage: pearStore,
        env: process.env
      })
    : null
)
ipcMain.handle('app:snap-access', (evt) =>
  guard.fromApp(evt) ? snapPlugs.access({ packaged: app.isPackaged }) : null
)
ipcMain.handle('app:afterUpdate', (evt) => {
  if (!guard.fromApp(evt)) return
  afterUpdate()
})
function afterUpdate() {
  if (!isWindows) relaunch()
  app.quit()
}
// HyperDHT takes its bootstrap nodes only when the worker starts
ipcMain.handle('app:relaunch', (evt) => {
  if (!guard.fromApp(evt) || closing || quitting || retrying || applying || applyRun) return false
  relaunch()
  app.quit()
  return true
})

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

// never logged: an invite is a way into its room, or an account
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
ipcMain.handle('app:take-link', (evt, kind) => {
  if (!guard.fromApp(evt) || shell.isLocked()) return null
  return linkInbox.take(kind)
})

if (!cmd.flags.mcp) app.setAsDefaultProtocolClient(protocol)

// an AI tool's `--mcp` takes no link: one here would open a window beside the running Capy
if (!cmd.flags.mcp) {
  app.on('open-url', (evt, url) => {
    evt.preventDefault()
    handleDeepLink(url)
  })
  if (typeof cmd.args.link === 'string') handleDeepLink(cmd.args.link)
}

// never the single-instance lock: a second Capy would quit and bring the running one's window up
if (cmd.flags.mcp) {
  mcp.serve(app, storageDir())
} else if (!app.requestSingleInstanceLock()) {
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
      storeInstall,
      name: productName + extension,
      relaunch,
      quit: () => app.quit(),
      closing: () => closing
    }
    if (await guardian.launch(guardContext).catch(report.onError)) return
    if (updates && !pearStore && (await installer.launch(guardContext).catch(report.onError))) {
      app.quit()
      return
    }
    if (updates && (await guardian.offerMove().catch(report.onError))) return
    guardian.init()
    try {
      extensionUi = extensionEntry()
    } catch (err) {
      report.onError(err)
    }
    guard.init({
      getWindows: () => BrowserWindow.getAllWindows(),
      devServerUrl: process.env.PEAR_DEV_SERVER_URL,
      extension: extensionUi
    })
    noDiskCopies(session.defaultSession)
    if (isMac && !app.isPackaged) app.dock.setIcon(path.join(__dirname, '..', 'build', 'icon.png'))

    createWindow().catch((err) => {
      console.error('Failed to create window:', err)
      app.quit()
    })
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
        toWorker: (message) => {
          const pipe = workers.get(mainWorkerSpecifier)
          if (pipe && !pipe.destroyed) pipe.write(JSON.stringify(message))
        },
        platform: process.platform
      })
    )
    start(() => contextMenu.init({ isProtecting: secure.isProtecting }))
    start(() =>
      screenShare.init({ getWindow: () => mainWindow, isProtecting: secure.isProtecting })
    )
    start(() => ink.init({ getWindow: () => mainWindow }))
    start(() => pdf.init({ getWindow: () => mainWindow, isProtecting: secure.isProtecting }))
    start(() => roomFiles.init({ getWindow: () => mainWindow, isProtecting: secure.isProtecting }))
    start(() => notices.init({ getWindow: () => mainWindow }))
    start(() => callKeys.init({ getWindow: () => mainWindow }))
    start(() => media.init())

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
