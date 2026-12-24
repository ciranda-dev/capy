const fs = require('fs')
const os = require('os')
const path = require('path')
const { pathToFileURL } = require('url')
const dom = require('./fake-dom.js')

const RENDERER = path.join(__dirname, '..', '..', 'renderer')
// the dictionaries hold no state: one copy for every boot, as ES modules are never freed
const I18N = path.join(RENDERER, 'js', 'i18n')
let run = null

function copyScripts(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (source === I18N) fs.symlinkSync(sharedI18n(), target, 'junction')
    else if (entry.isDirectory()) copyScripts(source, target)
    else if (entry.name.endsWith('.js')) fs.copyFileSync(source, target)
  }
}

function runFolder() {
  if (run) return run
  // a killed run never reaches its exit handler: the next one takes its folder away
  for (const name of fs.readdirSync(os.tmpdir())) {
    const pid = Number(/^capy-renderer-run-(\d+)$/.exec(name)?.[1])
    if (!pid || alive(pid)) continue
    try {
      fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true })
    } catch (err) {
      // another user's, in a shared /tmp, or another run cleaning it too
      if (!['EACCES', 'EPERM', 'EBUSY', 'ENOTEMPTY'].includes(err.code)) throw err
    }
  }
  const mine = path.join(os.tmpdir(), 'capy-renderer-run-' + process.pid)
  fs.rmSync(mine, { recursive: true, force: true })
  fs.mkdirSync(mine)
  process.once('exit', () => {
    try {
      fs.rmSync(mine, { recursive: true, force: true })
    } catch {} // the next run's sweep takes what is left
  })
  run = mine
  return run
}

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}

function sharedI18n() {
  const shared = path.join(runFolder(), 'shared')
  if (fs.existsSync(shared)) return path.join(shared, 'i18n')
  fs.mkdirSync(shared)
  fs.writeFileSync(path.join(shared, 'package.json'), '{ "type": "module" }')
  copyScripts(I18N, path.join(shared, 'i18n'))
  return path.join(shared, 'i18n')
}

async function boot({ extension = null } = {}) {
  const reported = []
  const uncaught = []
  const previousReportError = globalThis.reportError
  globalThis.reportError = (err) => reported.push(err)
  const onUncaught = (err) => uncaught.push(err)
  process.on('uncaughtException', onUncaught)
  process.on('unhandledRejection', onUncaught)

  const { ipc, body, uninstall } = dom.install()
  if (extension) globalThis.bridge.extension = () => Promise.resolve(extension)
  const html = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8')
  dom.parseInto(body, html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')))

  const dir = fs.mkdtempSync(path.join(runFolder(), 'boot-'))
  copyScripts(RENDERER, dir)
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }')
  const url = (file) => pathToFileURL(path.join(dir, file)).href
  const alive = dom.realTimers.setInterval(() => {}, 1000)
  await import(url('app.js'))

  const encoder = new TextEncoder()
  const frame = (message) => {
    const text = typeof message === 'string' ? message : JSON.stringify(message)
    ipc.main(encoder.encode(text))
  }
  const settle = (ms = 5) => new Promise((resolve) => dom.realTimers.setTimeout(resolve, ms))
  return {
    ipc,
    frame,
    settle,
    reported,
    uncaught,
    load: (file) => import(url(file)),
    close() {
      dom.realTimers.clearInterval(alive)
      process.off('uncaughtException', onUncaught)
      process.off('unhandledRejection', onUncaught)
      uninstall()
      globalThis.reportError = previousReportError
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

module.exports = { boot }
