// One person in an e2e scenario: a real Capy (the app's own electron/main.js) with fake media,
// driven from Electron's main process. Started by e2e/lib/run.js as
//
//   electron e2e/lib/harness.js <role> <storageDir> <sharedDir>
//
// with CAPY_E2E_SCENARIO naming the module in e2e/scenarios/. It runs that module's
// roles[<role>](h) with the helpers below and ends with `[role] RESULT: PASS|FAIL`.
// See e2e/README.md.
const path = require('path')
const { app, BrowserWindow, screen } = require('electron')
const { createLog } = require('./log')
const { createPage } = require('./page')
const { createShared } = require('./shared')
const { createCapy } = require('./capy')
const { createMain } = require('./main')
const fixtures = require('../fixtures/paths')

const [role, storage, shared] = process.argv.slice(2)
const scenarioName = process.env.CAPY_E2E_SCENARIO
if (!role || !storage || !shared || !scenarioName) {
  console.error(
    'usage: CAPY_E2E_SCENARIO=<name> electron e2e/lib/harness.js <role> <storage> <shared>'
  )
  process.exit(2)
}

const scenario = require(path.join(__dirname, '..', 'scenarios', scenarioName))
const person = personOf(role)
const tag = process.env.CAPY_E2E_TAG || 'dev'
const work = path.dirname(shared)
const out = createLog(role)

// Chromium's test keychain on macOS: safeStorage never asks for the login Keychain, and the
// installed Capy's key there ("Capy Safe Storage") is never read or touched
if (process.platform === 'darwin') app.commandLine.appendSwitch('use-mock-keychain')

// Off the screen (lib/hidden.js; run.sh sets it unless CAPY_TEST_HIDDEN=0)
if (process.env.CAPY_TEST_HIDDEN === '1') {
  require('./hidden').hideWindows({ role, frontFile: path.join(work, 'front'), out })
}

// Chromium's fake camera and microphone; a speech file is the microphone when the scenario
// gives this person one (a = ana, b = bruno by default), and more fake cameras when it asks
// (cameras: { a: 2 }, Chromium's device-count). Test-only switches, set here through
// app.commandLine and never app flags
app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
const cameras = Number(scenario.cameras?.[person]) || 1
if (cameras > 1) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream', `device-count=${cameras}`)
} else {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
}
app.commandLine.appendSwitch('disable-features', 'AudioServiceSandbox')
const speech = speechOf(scenario, person)
if (speech) app.commandLine.appendSwitch('use-file-for-fake-audio-capture', fixtures.speech(speech))
// Two or three apps share one screen: none of them may be throttled for being behind another
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
// Chromium's test keychain: the login Keychain and the real Capy's key are never touched
if (process.platform === 'darwin') app.commandLine.appendSwitch('use-mock-keychain')

// Whole worker messages in the renderer's console (bus.js), which the harness reads
process.env.CAPY_LOG_IPC = '1'
// A scenario's lower call limit (`callLimit`): main passes it to the worker
if (scenario.callLimit) process.env.CAPY_E2E_CALL_LIMIT = String(scenario.callLimit)
// …and the roles that play an app ignoring it (`forceCall`), which the others must give nothing
if (scenario.forceCall?.includes(role)) process.env.CAPY_E2E_FORCE_CALL = '1'

// The app's own main process, as `npm start -- --storage <dir> --no-updates` runs it, plus
// any flags the scenario's `before` hook added (CAPY_E2E_FLAGS, a JSON array)
const appDir = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
const appMain = path.join(appDir, 'electron', 'main.js')
const extra = process.env.CAPY_E2E_FLAGS ? JSON.parse(process.env.CAPY_E2E_FLAGS) : []
// A packaged app (the installed snap, e2e/snap/entry.js) parses process.argv.slice(1), the dev
// app slice(2): the app's main sees the same flags either way
process.argv =
  process.env.CAPY_E2E_PACKAGED === '1'
    ? [process.argv[0], '--storage', storage, '--no-updates', ...extra]
    : [process.argv[0], appMain, '--storage', storage, '--no-updates', ...extra]
// The app's own blind peers, relays and feedback inbox (package.json#capy) are real servers: a
// test never writes to them. main reads the same cached package.json, so it sees none; a scenario
// that needs one runs its own and passes its key (--blind-peer-key, --feedback-key)
// A scenario about what the AI finds (fakeQvac) runs the e2e's stand-in for workers/qvac.js
// (lib/fake-qvac.js) in its place: the app starts it the way it starts the real one
if (scenario.fakeQvac) {
  const PearRuntime = require(require.resolve('pear-runtime', { paths: [appDir] }))
  const run = PearRuntime.run.bind(PearRuntime)
  PearRuntime.run = (entrypoint, args, opts) =>
    run(
      /[\\/]workers[\\/]qvac\.js$/.test(entrypoint)
        ? path.join(__dirname, 'fake-qvac.js')
        : entrypoint,
      args,
      opts
    )
}
const appPkg = require(path.join(appDir, 'package.json'))
if (appPkg.capy) {
  appPkg.capy = { ...appPkg.capy, blindPeers: [], pushPeers: [], blindRelays: [], feedbackKey: '' }
}
require(appMain)

const worker = { messages: [], counts: {}, waiters: new Set() }
const pageErrors = []
const IPC = 'worker ipc [ /workers/main.js ]: '
const HEAVY = ['{"type":"audio"', '{"type":"video"']

app.on('web-contents-created', (evt, contents) => {
  contents.on('console-message', (event) => {
    if (isMainPage(contents)) onConsole(String(event.message), event.level)
  })
  contents.on('render-process-gone', (event, details) => {
    if (isMainPage(contents)) out.fail('the window crashed: ' + details.reason)
  })
  // The scenarios drive every screen, so the test release's hidden parts (css/simple.css) show,
  // unless the scenario looks at the test release itself (simple: true)
  contents.on('dom-ready', () => {
    if (scenario.simple || !isMainPage(contents)) return
    contents
      .executeJavaScript('document.querySelector(\'link[href$="simple.css"]\')?.remove()')
      .catch(() => {})
  })
})

function onConsole(text, level) {
  if (text.startsWith(IPC)) {
    const json = text.slice(IPC.length)
    const heavy = HEAVY.find((start) => json.startsWith(start))
    if (heavy) {
      const type = heavy.slice(9, -1)
      worker.counts[type] = (worker.counts[type] || 0) + 1
      return
    }
    let message = null
    try {
      message = JSON.parse(json)
    } catch {
      return
    }
    worker.counts[message.type] = (worker.counts[message.type] || 0) + 1
    worker.messages.push(message)
    out.file('ipc ' + (json.length > 400 ? json.slice(0, 400) + '…' : json))
    for (const waiter of worker.waiters) waiter(message)
    return
  }
  out.file(level + ': ' + text)
  // The worker's stderr is logged as an error too: its own diagnostics, kept in the log only
  if (level === 'error' && !text.startsWith('worker stderr')) pageErrors.push(text)
}

function isMainPage(contents) {
  try {
    return contents.getURL().endsWith('/renderer/index.html')
  } catch {
    return false
  }
}

async function mainWindow() {
  const started = Date.now()
  while (Date.now() - started < 30000) {
    const win = BrowserWindow.getAllWindows().find((w) => isMainPage(w.webContents))
    if (win && !win.webContents.isLoading()) return win
    await sleep(100)
  }
  throw new Error('the main window never loaded')
}

// Side by side: person a on the left, b on the right (c and more in between)
function place(win) {
  const slots = Math.max(1, Number(process.env.CAPY_E2E_SLOTS) || 1)
  const slot = Math.max(0, Number(process.env.CAPY_E2E_SLOT) || 0)
  const area = screen.getPrimaryDisplay().workArea
  const width = Math.max(720, Math.min(1200, Math.floor(area.width / Math.min(slots, 2))))
  const height = Math.max(520, Math.min(840, area.height))
  const x = slots > 1 ? Math.round(area.x + (slot * (area.width - width)) / (slots - 1)) : area.x
  win.setBounds({ x, y: area.y, width, height })
}

app.whenReady().then(async () => {
  const limit = Number(process.env.CAPY_E2E_TIMEOUT) || scenario.timeout || 300000
  const timer = setTimeout(() => {
    out.fail(`timed out after ${Math.round(limit / 1000)}s`)
    finish()
  }, limit)
  let win = null
  try {
    win = await mainWindow()
    win.webContents.setBackgroundThrottling(false)
    if (process.env.CAPY_E2E_SOUND !== '1') win.webContents.setAudioMuted(true)
    place(win)
    // Which window the pointer and keys go to is the OS's: a blur mid-step explains a hold or a
    // hover that never happened, so the log says when this window lost the front
    win.on('blur', () => {
      out.file('window: lost the focus')
      // (a hidden run's front is another role, which lib/hidden.js keeps)
      if (process.platform !== 'darwin' || process.env.CAPY_TEST_HIDDEN === '1') return
      // (what has the front now, as macOS says it)
      require('child_process').exec(
        'lsappinfo info -only name "$(lsappinfo front)"',
        (err, stdout) => out.file('window: the front is now ' + (err ? '?' : stdout.trim()))
      )
    })
    const h = helpers(win)
    h.finish = async () => {
      clearTimeout(timer)
      await finish(h)
    }
    const fn = scenario.roles && scenario.roles[role]
    if (typeof fn !== 'function') throw new Error(`the scenario has no role "${role}"`)
    await fn(h)
    clearTimeout(timer)
    await finish(h)
  } catch (err) {
    clearTimeout(timer)
    out.fail(err && err.e2e ? err.message : (err && err.stack) || String(err))
    if (win && !win.isDestroyed()) await createPage(win, out, work).shot('failure').catch(noop)
    await finish()
  }
})

function helpers(win) {
  const page = createPage(win, out, work)
  const h = {
    role,
    person,
    tag,
    storage,
    shared,
    work,
    scenario: scenarioName,
    app,
    win,
    fixtures,
    worker,
    pageErrors,
    log: out.log,
    check: out.check,
    sleep,
    ...page,
    ...createShared(shared, out),
    ...createMain(win, out),
    waitMessage: (type, pred, ms, what) => waitMessage(type, pred, ms, what)
  }
  Object.assign(h, createCapy(h))
  return h
}

// The first worker message of `type` that passes `pred`, from the start of the run
function waitMessage(type, pred = () => true, ms = 30000, what = `a "${type}" message`) {
  const match = (message) => message.type === type && pred(message)
  const seen = worker.messages.find(match)
  if (seen) return Promise.resolve(seen)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.waiters.delete(waiter)
      reject(out.timeout(what, ms))
    }, ms)
    function waiter(message) {
      if (!match(message)) return
      clearTimeout(timer)
      worker.waiters.delete(waiter)
      resolve(message)
    }
    worker.waiters.add(waiter)
  })
}

let finishing = false

function finish(h) {
  if (finishing) return
  finishing = true
  if (h && scenario.checkErrors !== false) {
    const ignore = scenario.ignoreErrors || []
    const errors = pageErrors.filter((text) => !ignore.some((re) => re.test(text)))
    out.check(
      errors.length === 0,
      'no errors in the page' + (errors.length ? ': ' + errors[0] : '')
    )
  }
  out.result()
  // The app's own two-pass quit, so the worker closes its stores before the next run opens them
  setTimeout(() => app.exit(out.failed ? 1 : 0), 20000).unref()
  app.quit()
}

function personOf(name) {
  return name.replace(/(-.*|\d+)$/, '')
}

function speechOf(module, who) {
  if (module.speech === false) return null
  const map = module.speech || { a: 'ana', b: 'bruno' }
  return map[who] || null
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function noop() {}
