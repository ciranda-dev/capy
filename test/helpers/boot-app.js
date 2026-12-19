const fs = require('fs')
const os = require('os')
const path = require('path')
const { pathToFileURL } = require('url')
const dom = require('./fake-dom.js')

const RENDERER = path.join(__dirname, '..', '..', 'renderer')

function copyScripts(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) copyScripts(source, target)
    else if (entry.name.endsWith('.js')) fs.copyFileSync(source, target)
  }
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

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-renderer-'))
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
