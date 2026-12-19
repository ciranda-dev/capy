const test = require('brittle')
const fs = require('fs')
const path = require('path')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

// The real PDF worker: workers/pdf.js, capy-worker's PDF worker, spawned the way main spawns a
// worker (bare-sidecar, its pipe framed), and driven by the window's own client
// (renderer/js/views/call/pdf-worker.js) through a bridge that does what main does. A page that
// hangs (a document PDFium may spend a minute on) gets the worker's process killed at the client's
// deadline, and the next document opens in a fresh one and draws: the call goes on, and nothing of
// it ever reached the main worker. Node only (bare-sidecar is main's).

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'pdf-worker.js')

function client() {
  const source = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
  return new Function(source + '\nreturn { createPdfWorker }')()
}

// What main does for a window (electron/main.js getWorker, pear:stopWorker), for this one worker
function bridgeOf(entry) {
  const Sidecar = require('bare-sidecar')
  const FramedStream = require('framed-stream')
  const on = { ipc: [], exit: [] }
  const exits = []
  let worker = null
  let pipe = null
  let exited = null
  return {
    exits,
    startWorker() {
      if (worker) return Promise.resolve('running')
      worker = new Sidecar(entry)
      pipe = new FramedStream(worker)
      pipe.on('data', (data) => on.ipc.forEach((fn) => fn(data)))
      pipe.on('error', () => {})
      const process = worker
      exited = new Promise((resolve) =>
        process.once('exit', (code, signal) => {
          if (worker === process) worker = null
          exits.push(signal || code)
          on.exit.forEach((fn) => fn(code))
          resolve()
        })
      )
      return Promise.resolve(true)
    },
    stopWorker() {
      if (!worker) return Promise.resolve(false)
      const exit = exited
      pipe.destroy()
      return exit.then(() => true)
    },
    writeWorkerIPC(specifier, data) {
      if (!pipe || pipe.destroyed) return Promise.resolve(false)
      return Promise.resolve(pipe.write(data))
    },
    onWorkerIPC(specifier, fn) {
      on.ipc.push(fn)
    },
    onWorkerExit(specifier, fn) {
      on.exit.push(fn)
    }
  }
}

// A PDF of one Letter page per content stream
function pdfOf(contents) {
  const kids = contents.map((_, i) => `${3 + i * 2} 0 R`).join(' ')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${contents.length} >>`
  ]
  contents.forEach((content, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + i * 2} 0 R >>`
    )
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  })
  let out = '%PDF-1.4\n'
  const offsets = objects.map((object, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${object}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const at of offsets) out += String(at).padStart(10, '0') + ' 00000 n \n'
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out)
}

test(
  'a page that hangs gets the PDF worker killed, and the next document opens in a fresh one',
  { skip: isBare, timeout: 60000 },
  async (t) => {
    const dir = await t.tmp()
    let lines = '0.1 w\n'
    for (let i = 0; i < 300000; i++) {
      lines += `${(i * 7) % 600} ${(i * 13) % 780} m ${(i * 11) % 600} ${(i * 17) % 780} l S\n`
    }
    const heavy = path.join(dir, 'Heavy.pdf')
    fs.writeFileSync(heavy, pdfOf([lines]))
    const small = path.join(dir, 'Small.pdf')
    fs.writeFileSync(small, pdfOf(['1 0 0 rg 0 0 306 792 re f', '0 0 1 rg 0 0 612 396 re f']))

    const bridge = bridgeOf(path.join(__dirname, '..', 'workers', 'pdf.js'))
    const pdf = client().createPdfWorker({ bridge, deadline: 2000 })
    t.teardown(() => pdf.close())

    t.alike(await pdf.open(heavy), { name: 'Heavy', pages: 1 })
    // PDFium may spend a minute on a page here: only the client's deadline stops it
    await bridge.writeWorkerIPC(
      '/workers/pdf.js',
      JSON.stringify({ type: 'config', pageTime: 60000 })
    )
    const started = Date.now()
    try {
      await pdf.page(1)
      t.fail('the page was drawn')
    } catch (err) {
      t.is(err.reason, 'late', 'late: ' + (Date.now() - started) + ' ms')
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
    t.alike(bridge.exits, ['SIGTERM'], "the worker's process was killed")
    t.absent(pdf.running)

    t.alike(await pdf.open(small), { name: 'Small', pages: 2 }, 'a fresh worker opens the next one')
    const page = await pdf.page(2)
    t.alike([page.width, page.height], [1484, 1920])
    t.ok(page.data.startsWith('/9j/'), 'a JPEG')
    await pdf.close()
    t.alike(bridge.exits, ['SIGTERM', 'SIGTERM'], 'and stopped when presenting stops')
  }
)
