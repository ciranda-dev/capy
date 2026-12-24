const { app, dialog, ipcMain } = require('electron')
const fs = require('fs')
const path = require('path')
const guard = require('./guard')
const install = require('./install')
const report = require('./report')
const U = require('capy-worker/lib/updates')

const LANGUAGE_FILE = 'capy-language.json'
const LANGUAGES = ['en', 'pt-BR', 'es', 'ar']

let ctx = null
let record = null
let watching = false
let booted = false
let bootTimer = null
let words = null

function file() {
  return path.join(ctx.dir, 'pear-runtime', U.GUARD)
}

function save(next) {
  record = next
  return U.writeGuard(file(), next).catch((err) => console.error('update guard:', err.message))
}

async function launch(opts) {
  ctx = opts
  // a store or a package updates that copy, and its guard record may be a self-updating AppImage's
  if (!app.isPackaged || ctx.storeInstall) return false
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
    report.onError(new Error(`Update to ${failed.version} did not start twice: ${err.message}`))
    await save({ ...failed, status: 'good', reason: 'no-previous' })
    return false
  }
  await save(U.rolledBack(failed, { reason }))
  ctx.relaunch()
  app.exit(0)
  return true
}

function language() {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), LANGUAGE_FILE)))
    if (LANGUAGES.includes(saved.lang)) return saved.lang
  } catch {}
  for (const system of [...(app.getPreferredSystemLanguages?.() || []), app.getLocale()]) {
    const base = String(system).toLowerCase().split(/[-_]/)[0]
    const found = LANGUAGES.find((code) => code.toLowerCase().split('-')[0] === base)
    if (found) return found
  }
  return 'en'
}

function rememberLanguage(lang) {
  try {
    const at = path.join(app.getPath('userData'), LANGUAGE_FILE)
    fs.mkdirSync(path.dirname(at), { recursive: true })
    fs.writeFileSync(at, JSON.stringify({ lang }))
  } catch {}
}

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

function t(text, vars) {
  if (!words) words = dictionary(language())
  let out = words[text] ?? text
  if (Array.isArray(out)) out = out[out.length - 1]
  return vars ? out.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? vars[name] : all)) : out
}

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

async function moveLinux() {
  const result = await install.run({ dir: ctx.dir, version: ctx.version, force: true })
  if (result.done === 'stay') throw result.error
  if (result.done !== 'relaunch') return false
  ctx.quit()
  return true
}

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
