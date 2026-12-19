const test = require('brittle')
const fs = require('fs')
const path = require('path')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

// renderer/js/views/call/pdf-worker.js: the window's client for the PDF worker, read and evaluated
// here as test/deck-state.js does, over a stand-in bridge and clock. A worker that is late (a hung
// document) or whose reader broke (a trap) is killed through main, every request waiting on it
// fails, and the next one starts a fresh worker. test/pdf-worker.js runs the real worker. The
// window's code: Node runs it (Bare has no TextDecoder, which Chromium gives it).
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'pdf-worker.js')
const source = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const lib = new Function(
  source + '\nreturn { PDF_WORKER, DEADLINE, STARTUP, LOST, pdfFailure, createPdfWorker }'
)()
const { PDF_WORKER, DEADLINE, STARTUP, LOST, createPdfWorker } = lib

// A clock that only moves when told
function clock() {
  let now = 0
  let next = 1
  const timers = new Map()
  return {
    setTimeout(fn, ms) {
      const id = next++
      timers.set(id, { fn, at: now + ms })
      return id
    },
    clearTimeout(id) {
      timers.delete(id)
    },
    advance(ms) {
      now += ms
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id)
          timer.fn()
        }
      }
    }
  }
}

// The bridge: a worker that answers as `reply(msg)` says (null: never), said 'ready' as `hello`
function bridge({ reply = () => null, hello = { available: true, sealed: true }, start } = {}) {
  const calls = []
  const on = { ipc: null, exit: null }
  const encoder = new TextEncoder()
  const say = (msg) => on.ipc(encoder.encode(JSON.stringify(msg)))
  const b = {
    calls,
    say,
    exit: (code) => on.exit(code),
    raw: (bytes) => on.ipc(bytes),
    onWorkerIPC(specifier, fn) {
      calls.push(['onWorkerIPC', specifier])
      on.ipc = fn
    },
    onWorkerExit(specifier, fn) {
      on.exit = fn
    },
    startWorker(specifier) {
      calls.push(['start', specifier])
      if (start) return start()
      if (hello) queueMicrotask(() => say({ type: 'ready', ...hello }))
      return Promise.resolve(true)
    },
    stopWorker(specifier) {
      calls.push(['stop', specifier])
      return Promise.resolve(true)
    },
    writeWorkerIPC(specifier, data) {
      const msg = JSON.parse(data)
      calls.push(['write', msg.type, msg.id])
      const answer = reply(msg)
      if (answer) queueMicrotask(() => say({ id: msg.id, ...answer }))
      return Promise.resolve(true)
    }
  }
  return b
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

async function reasonOf(promise) {
  try {
    await promise
    return null
  } catch (err) {
    return err.reason
  }
}

test(
  'should open a PDF and draw its pages in the PDF worker, started once',
  { skip: isBare },
  async (t) => {
    const b = bridge({
      reply: (msg) =>
        msg.type === 'open'
          ? { type: 'opened', ok: true, name: 'Plan', pages: 3 }
          : { type: 'page', ok: true, page: msg.page, width: 10, height: 20, data: 'AAAA' }
    })
    const pdf = createPdfWorker({ bridge: b })
    t.is(PDF_WORKER, '/workers/pdf.js')
    t.is(DEADLINE, 5000)
    t.absent(pdf.running)
    t.alike(await pdf.open('/a.pdf', 'Plan.pdf'), { name: 'Plan', pages: 3 })
    t.ok(pdf.running)
    t.alike(await pdf.page(2), { width: 10, height: 20, data: 'AAAA' })
    t.alike(
      b.calls.filter(([what]) => what === 'start' || what === 'write'),
      [
        ['start', '/workers/pdf.js'],
        ['write', 'open', 1],
        ['write', 'page', 2]
      ]
    )
    await pdf.close()
    t.alike(b.calls.at(-1), ['stop', '/workers/pdf.js'], 'presenting stopped: the worker goes')
    t.absent(pdf.running)
    await pdf.close()
    t.is(b.calls.filter(([what]) => what === 'stop').length, 1, 'nothing to stop twice')
  }
)

test(
  'should kill a worker that is late (a hung document) and start a fresh one',
  { skip: isBare },
  async (t) => {
    const timers = clock()
    let hang = true
    const b = bridge({
      reply: (msg) => {
        if (msg.type === 'open') return { type: 'opened', ok: true, name: 'Big', pages: 9 }
        return hang
          ? null
          : { type: 'page', ok: true, page: msg.page, width: 1, height: 1, data: 'A' }
      }
    })
    const pdf = createPdfWorker({ bridge: b, timers })
    await pdf.open('/big.pdf')
    const page = reasonOf(pdf.page(1))
    const other = reasonOf(pdf.page(2))
    await tick()
    timers.advance(DEADLINE - 1)
    await tick()
    t.absent(
      b.calls.some(([what]) => what === 'stop'),
      'not before its deadline'
    )
    timers.advance(1)
    t.is(await page, 'late')
    t.is(await other, 'late', 'every request on it fails')
    t.ok(LOST.has('late'))
    t.alike(
      b.calls.filter(([what]) => what === 'stop'),
      [['stop', '/workers/pdf.js']],
      'killed'
    )
    t.absent(pdf.running)

    // the call goes on: the next document starts a fresh worker
    hang = false
    await tick()
    t.alike(await pdf.open('/small.pdf'), { name: 'Big', pages: 9 })
    t.ok(await pdf.page(1))
    t.is(b.calls.filter(([what]) => what === 'start').length, 2, 'a fresh worker')
  }
)

test(
  'should kill a worker whose reader broke (a trap), and one that never said it was ready',
  { skip: isBare },
  async (t) => {
    const b = bridge({
      reply: (msg) =>
        msg.type === 'open'
          ? { type: 'opened', ok: true, name: 'X', pages: 2 }
          : { type: 'page', ok: false, page: msg.page, reason: 'broken' }
    })
    const pdf = createPdfWorker({ bridge: b })
    await pdf.open('/x.pdf')
    t.is(await reasonOf(pdf.page(1)), 'broken')
    t.alike(b.calls.at(-1), ['stop', '/workers/pdf.js'], 'killed')

    const timers = clock()
    const mute = bridge({ hello: null })
    const quiet = createPdfWorker({ bridge: mute, timers })
    const opening = reasonOf(quiet.open('/x.pdf'))
    await tick()
    timers.advance(DEADLINE)
    await tick()
    t.absent(
      mute.calls.some(([what]) => what === 'stop'),
      'a start has longer than a page'
    )
    timers.advance(STARTUP - DEADLINE)
    t.is(await opening, 'late', 'no ready in time')
    t.alike(mute.calls.at(-1), ['stop', '/workers/pdf.js'])
  }
)

test(
  "should say a worker's own reasons, and lose what it held when it exits by itself",
  { skip: isBare },
  async (t) => {
    const b = bridge({
      reply: (msg) => {
        if (msg.path === '/locked.pdf') return { type: 'opened', ok: false, reason: 'password' }
        if (msg.path === '/odd.pdf') return { type: 'opened', ok: false }
        if (msg.type === 'open') return { type: 'opened', ok: true, name: 'A', pages: 1 }
        return null
      }
    })
    const pdf = createPdfWorker({ bridge: b })
    t.is(await reasonOf(pdf.open('/locked.pdf')), 'password')
    t.is(await reasonOf(pdf.open('/odd.pdf')), 'failed')
    await pdf.open('/a.pdf')
    const page = reasonOf(pdf.page(1))
    await tick()
    b.say({ type: 'page', id: 999, ok: true }) // nobody's
    b.say({ type: 'other' })
    b.say(null)
    b.exit(null)
    t.is(await page, 'exited')
    t.absent(pdf.running)
    t.absent(
      b.calls.some(([what]) => what === 'stop'),
      'nothing to stop: it went'
    )
  }
)

test(
  "should say a device that can't read PDFs, and a worker main wouldn't start",
  { skip: isBare },
  async (t) => {
    const none = bridge({ hello: { available: false } })
    t.is(await reasonOf(createPdfWorker({ bridge: none }).open('/a.pdf')), 'unavailable')

    const refused = bridge({ start: () => Promise.resolve(false) })
    t.is(await reasonOf(createPdfWorker({ bridge: refused }).open('/a.pdf')), 'exited')

    const failing = bridge({ start: () => Promise.reject(new Error('no')) })
    t.is(await reasonOf(createPdfWorker({ bridge: failing }).open('/a.pdf')), 'exited')
  }
)

test(
  'should wait for a stop under way before it starts again, and ignore what is not JSON',
  { skip: isBare },
  async (t) => {
    let release
    const b = bridge({ reply: () => ({ type: 'opened', ok: true, name: 'A', pages: 1 }) })
    b.stopWorker = () => new Promise((resolve) => (release = () => resolve(true)))
    const pdf = createPdfWorker({ bridge: b })
    await pdf.open('/a.pdf')
    const stopped = pdf.close()
    t.is(pdf.close(), stopped, 'one stop at a time')
    const again = pdf.open('/b.pdf')
    await tick()
    t.is(b.calls.filter(([what]) => what === 'start').length, 1, 'not while the first one stops')
    b.exit(null) // its exit, heard while it stops: nothing more to drop
    release()
    await stopped
    t.ok(await again)
    t.is(b.calls.filter(([what]) => what === 'start').length, 2)

    t.execution(() => b.raw(new TextEncoder().encode('not json')), 'a frame that is not JSON')
  }
)
