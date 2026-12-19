// Spawns workers/main.js the way getWorker() in electron/main.js does (six args,
// updates off) and checks that it answers over the FramedStream pipe.
// usage: node smoke-worker.js <appDir> [jsonMessage] [expectedType]
const fs = require('fs')
const os = require('os')
const path = require('path')

const [appDir = '.', message, expected] = process.argv.slice(2)
const root = path.resolve(appDir)
const PearRuntime = require(path.join(root, 'node_modules', 'pear-runtime'))
const FramedStream = require(path.join(root, 'node_modules', 'framed-stream'))
const pkg = require(path.join(root, 'package.json'))

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'pear-smoke-'))
const worker = PearRuntime.run(path.join(root, 'workers', 'main.js'), [
  false,
  pkg.version,
  pkg.upgrade,
  pkg.productName + '.app',
  storage,
  null
])
const pipe = new FramedStream(worker)
const timer = setTimeout(() => finish(false, 'timeout after 20s'), 20000)
let done = false

worker.stdout.on('data', (data) => process.stdout.write('[worker stdout] ' + data))
worker.stderr.on('data', (data) => process.stdout.write('[worker stderr] ' + data))
worker.once('exit', (code) => finish(false, 'worker exited with code ' + code))

pipe.on('data', (data) => {
  const text = data.toString()
  console.log('[from worker]', text)
  if (text === 'Hello from worker') {
    if (!message) return finish(true, 'worker booted')
    pipe.write(message)
    return
  }
  let parsed = null
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = null
  }
  if (parsed && parsed.type === expected) finish(true, 'got ' + expected)
})

function finish(ok, reason) {
  if (done) return
  done = true
  clearTimeout(timer)
  console.log(ok ? 'OK' : 'FAIL', '-', reason)
  pipe.destroy()
  setTimeout(() => process.exit(ok ? 0 : 1), 300)
}
