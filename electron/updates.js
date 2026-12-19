// Updates that never need a reinstall, the main process's part:
// - macOS, a packaged app outside Applications (a mounted .dmg, Downloads, a translocated copy):
//   before the window is drawn it offers to move itself, with Electron's own
//   app.isInApplicationsFolder() and app.moveToApplicationsFolder() (which copies the app, clears
//   its quarantine, relaunches from Applications and detaches the disk image). A Capy already in
//   Applications is replaced when it is older and opened instead when it is not
//   (workers/lib/updates.js#moveDecision). "Not now" asks again at the next launch;
// - Linux, an AppImage where it can't be written: "Move it for me" is the install in
//   electron/install.js (copied into ~/Applications/Capy.AppImage, a desktop entry and icons,
//   opened from there);
// - the guard: the worker that applied an update wrote a 'trial' record; each launch of the new
//   version is counted until its worker says 'booted'. One that crashes, or doesn't boot within
//   BOOT_MS, is tried once more; a second one in a row puts the previous app back (kept by the
//   worker before the swap) and relaunches it, which then reports it to the window's error log.
//   Windows' MSIX keeps no previous package, so there it relaunches once and reports.
// The guard's logic and its file are workers/lib/updates.js's, shared with the worker.
const { app, dialog, ipcMain } = require('electron')
const fs = require('fs')
const path = require('path')
const guard = require('./guard')
const install = require('./install')
const report = require('./report')
const U = require('capy-worker/lib/updates')

const LANGUAGE_FILE = 'capy-language.json'
const LANGUAGES = ['en', 'pt-BR', 'es', 'ar'] // renderer/js/i18n.js

let ctx = null // { dir, version, appPath, name, relaunch, quit }
let record = null
let watching = false // this launch is a new version's trial
let booted = false
let bootTimer = null
let words = null // the words for the dialogs shown before the window has sent its own

function file() {
  return path.join(ctx.dir, 'pear-runtime', U.GUARD)
}

function save(next) {
  record = next
  return U.writeGuard(file(), next).catch((err) => console.error('update guard:', err.message))
}

// At launch, before the window: the guard's decision for this version. Resolves true when the
// app is going back to the previous version (it relaunches, nothing else should start)
async function launch(opts) {
  ctx = opts
  if (!app.isPackaged) return false
  record = await U.readGuard(file())
  const { action, record: next } = U.onLaunch(record, { version: ctx.version })
  if (action === 'none') return false
  await save(next)
  if (action === 'report') {
    report.onError(
      new Error(
        `Update to ${next.version} did not start on this computer twice, so Capy went back to ${next.from}`
      )
    )
    return false
  }
  if (action === 'rollback') return goBack('boot')
  if (action === 'try') watching = true
  return false
}

// The main worker is up: its 'booted' marks the version good; an exit or the clock first counts
function watchBoot({ pipe, worker }) {
  if (!watching || booted) return
  const onData = (data) => {
    if (data.length > 200 || !data.toString().startsWith('{"type":"booted"')) return
    pipe.removeListener('data', onData)
    clearTimeout(bootTimer)
    booted = true
    const { record: next, drop } = U.onBooted(record, { version: ctx.version })
    save(next)
    if (drop) fs.promises.rm(drop, { recursive: true, force: true }).catch(() => {})
  }
  pipe.on('data', onData)
  worker.once('exit', (code) => {
    if (!booted && !ctx.closing()) bootFailed(`the worker exited (${code})`)
  })
  bootTimer = setTimeout(() => bootFailed('the worker did not boot in time'), U.BOOT_MS)
}

let failing = false
async function bootFailed(why) {
  if (booted || failing) return
  failing = true
  clearTimeout(bootTimer)
  console.error('update guard:', why)
  const { action, record: next } = U.onBootFailed(record, { version: ctx.version })
  await save(next)
  if (action === 'rollback') return goBack('boot')
  if (action === 'relaunch') {
    ctx.relaunch()
    ctx.quit()
  }
}

// A quit before 'booted' doesn't count against the version
function quitting() {
  clearTimeout(bootTimer)
  if (watching && !booted) save(U.onQuit(record))
}

async function goBack(reason) {
  const failed = record
  try {
    await U.rollback({
      platform: process.platform,
      app: ctx.appPath,
      previous: failed.previous,
      aside: path.join(ctx.dir, 'pear-runtime', 'failed', ctx.name)
    })
  } catch (err) {
    // No previous app (Windows, or one that couldn't be kept): this version goes on as it can,
    // and the window's error log has it
    report.onError(new Error(`Update to ${failed.version} did not start twice: ${err.message}`))
    await save({ ...failed, status: 'good', reason: 'no-previous' })
    return false
  }
  await save(U.rolledBack(failed, { reason }))
  ctx.relaunch()
  app.exit(0)
  return true
}

// ---- Moving the app where it can update itself

function language() {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), LANGUAGE_FILE)))
    if (LANGUAGES.includes(saved.lang)) return saved.lang
  } catch {}
  // Nothing saved yet: the computer's first language that Capy speaks, else English
  for (const system of [...(app.getPreferredSystemLanguages?.() || []), app.getLocale()]) {
    const base = String(system).toLowerCase().split(/[-_]/)[0]
    const found = LANGUAGES.find((code) => code.toLowerCase().split('-')[0] === base)
    if (found) return found
  }
  return 'en'
}

// The window sends its language with every load (shell.setLook); the next launch's first
// dialog, drawn before the window, reads it
function rememberLanguage(lang) {
  try {
    const at = path.join(app.getPath('userData'), LANGUAGE_FILE)
    fs.mkdirSync(path.dirname(at), { recursive: true })
    fs.writeFileSync(at, JSON.stringify({ lang }))
  } catch {}
}

// The words of renderer/js/i18n/<language>.js, read the way scripts/i18n-check.js reads them
function dictionary(lang) {
  if (!LANGUAGES.includes(lang) || lang === 'en') return {}
  try {
    const at = path.join(__dirname, '..', 'renderer', 'js', 'i18n', lang + '.js')
    const source = fs.readFileSync(at, 'utf8').replace('export default', 'return')
    return new Function(source)() // eslint-disable-line no-new-func
  } catch {
    return {}
  }
}

// Before the page sends its words (shell.t), the dialogs use the saved language's own
function t(text, vars) {
  if (!words) words = dictionary(language())
  let out = words[text] ?? text
  if (Array.isArray(out)) out = out[out.length - 1] // a plural form (Arabic): these dialogs have no counts
  return vars ? out.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? vars[name] : all)) : out
}

// At launch, before the window, a packaged Mac app outside Applications that can't update itself
// where it is (translocated, on a disk image, read-only, someone else's: the worker's own placeOf,
// read here the same way) offers to move. One in a place it updates from is left alone. Resolves
// true when it moves (the app relaunches from Applications)
async function offerMove() {
  if (process.platform !== 'darwin' || !app.isPackaged || app.isInApplicationsFolder()) {
    return false
  }
  const place = await U.inspectPlace({
    platform: process.platform,
    app: ctx?.appPath || null,
    dir: ctx?.dir || app.getPath('userData')
  }).catch(() => null)
  if (place && place.writable) return false
  const { response } = await dialog.showMessageBox({
    type: 'question',
    message: t('Capy can’t update itself from where it is now. Move it to Applications?'),
    buttons: [t('Move'), t('Not now')],
    defaultId: 0,
    cancelId: 1
  })
  if (response !== 0) return false
  return moveMac()
}

function moveMac() {
  let openTheirs = null
  try {
    const moved = app.moveToApplicationsFolder({
      conflictHandler: (conflict) => {
        const theirs = path.join('/Applications', ctx.name)
        const decision = U.moveDecision({
          conflict,
          ours: ctx.version,
          theirs: bundleVersion(theirs)
        })
        if (decision === 'open-theirs') openTheirs = theirs
        return decision !== 'open-theirs'
      }
    })
    if (openTheirs) {
      app.relaunch({
        execPath: path.join(openTheirs, 'Contents', 'MacOS', ctx.name.replace(/\.app$/, ''))
      })
      app.exit(0)
      return true
    }
    return moved
  } catch (err) {
    dialog.showErrorBox(t('Capy couldn’t move itself'), err.message)
    return false
  }
}

function bundleVersion(bundle) {
  try {
    return U.plistVersion(fs.readFileSync(path.join(bundle, 'Contents', 'Info.plist'), 'utf8'))
  } catch {
    return null
  }
}

// Linux: the same install as at launch (electron/install.js): the AppImage copied to
// ~/Applications/Capy.AppImage, its desktop entry and icons written, and opened from there
async function moveLinux() {
  const result = await install.run({ dir: ctx.dir, version: ctx.version, force: true })
  if (result.done === 'stay') throw result.error
  if (result.done !== 'relaunch') return false
  ctx.quit() // the copy starts when this one is gone
  return true
}

// The update card's and About's "Move to Applications" / "Move it for me" (never during a call:
// the window doesn't offer it then)
function init() {
  ipcMain.handle('app:move-app', async (evt) => {
    if (!guard.fromApp(evt) || !app.isPackaged) return { ok: false, reason: 'dev' }
    try {
      if (process.platform === 'darwin') return { ok: moveMac() }
      if (process.platform === 'linux') return { ok: await moveLinux() }
      return { ok: false, reason: 'unsupported' }
    } catch (err) {
      return { ok: false, ...U.failureOf(err) }
    }
  })
}

module.exports = { launch, watchBoot, quitting, offerMove, init, rememberLanguage }
