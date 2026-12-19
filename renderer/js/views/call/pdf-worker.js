// The window's client for the PDF worker (workers/pdf.js, capy-worker's process that reads a presented PDF with
// PDFium compiled to WebAssembly and holds nothing else). The main worker never reads a PDF: this window opens the
// document in the PDF worker, asks it for the pages (its own stage's, and those somebody in the call wants, which
// it hands to the main worker), and kills it, through main (pear:stopWorker, the one worker a window may stop),
// when an answer is late (DEADLINE), when the reader trapped on the document, and when presenting stops. A fresh
// one starts the next time one is needed. The worker speaks one JSON object per frame (capy-worker's
// lib/pdfservice.js).
//
// No imports, so test/pdf-worker-client.js runs it as it is: `bridge` is window.bridge's startWorker, stopWorker,
// writeWorkerIPC, onWorkerIPC and onWorkerExit.
export const PDF_WORKER = '/workers/pdf.js'
export const DEADLINE = 5000 // ms the worker has for an answer before it is killed
// ms a worker has to start and say it is ready (its modules and the 4 MB module compiled; a cold
// start of a packaged app took 2 s): not a document's time, which DEADLINE bounds
export const STARTUP = 15000

// Why a request failed, as `reason`: the worker's own ('not-pdf', 'too-big', 'password',
// 'unreadable', 'page', 'slow', 'closed', 'unavailable', 'failed'), or this client's: 'late' (no
// answer in time: killed), 'broken' (the reader trapped: killed), 'exited' (the worker went by
// itself), 'stopped' (this window stopped it)
export function pdfFailure(reason) {
  const err = new Error('PDF: ' + reason)
  err.reason = reason
  return err
}

// The reasons after which the worker is gone, and its document with it
export const LOST = new Set(['late', 'broken', 'exited'])

export function createPdfWorker({
  bridge,
  deadline = DEADLINE,
  startup = STARTUP,
  timers = globalThis
}) {
  const decoder = new TextDecoder('utf-8')
  let ready = null // the worker's 'ready' ({ available, sealed }), while one runs
  let onReady = null // { resolve, reject } of `ready`, until it is said
  let stopping = null // the stop under way, which a new start waits for
  let next = 1
  const waiting = new Map() // request id -> { resolve, reject, timer }

  bridge.onWorkerIPC(PDF_WORKER, (bytes) => {
    let msg
    try {
      msg = JSON.parse(decoder.decode(bytes))
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'ready') {
      if (onReady) onReady.resolve(msg)
      onReady = null
      return
    }
    const job = waiting.get(msg.id)
    if (!job) return
    waiting.delete(msg.id)
    timers.clearTimeout(job.timer)
    job.resolve(msg)
  })
  // one that exits by itself (out of memory, a crash) takes its document with it
  bridge.onWorkerExit(PDF_WORKER, () => {
    if (!stopping) drop('exited')
  })

  // Every request still waiting fails, and the worker is gone from here
  function drop(reason) {
    ready = null
    if (onReady) onReady.reject(pdfFailure(reason))
    onReady = null
    for (const job of waiting.values()) {
      timers.clearTimeout(job.timer)
      job.reject(pdfFailure(reason))
    }
    waiting.clear()
  }

  function within(promise, reason, ms = deadline) {
    return new Promise((resolve, reject) => {
      const timer = timers.setTimeout(() => {
        reject(pdfFailure(reason))
        kill(reason)
      }, ms)
      promise.then(
        (value) => {
          timers.clearTimeout(timer)
          resolve(value)
        },
        (err) => {
          timers.clearTimeout(timer)
          reject(err)
        }
      )
    })
  }

  async function start() {
    if (stopping) await stopping
    if (!ready) {
      ready = new Promise((resolve, reject) => (onReady = { resolve, reject }))
      ready.catch(() => {}) // a worker that went before it was ready: said to whoever waits
      const started = ready
      Promise.resolve(bridge.startWorker(PDF_WORKER)).then(
        (ok) => {
          if (ok === false && ready === started) drop('exited')
        },
        () => {
          if (ready === started) drop('exited')
        }
      )
    }
    return within(ready, 'late', startup)
  }

  // Ends the worker's process, and with it whatever it held
  function kill(reason = 'stopped') {
    if (stopping) return stopping
    const had = ready !== null
    drop(reason)
    if (!had) return Promise.resolve()
    stopping = Promise.resolve(bridge.stopWorker(PDF_WORKER))
      .catch(() => false)
      .then(() => {
        stopping = null
      })
    return stopping
  }

  async function request(message) {
    const hello = await start()
    if (hello.available !== true) throw pdfFailure('unavailable')
    const id = next++
    const answer = new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject, timer: null })
      Promise.resolve(bridge.writeWorkerIPC(PDF_WORKER, JSON.stringify({ ...message, id }))).catch(
        () => {}
      )
    })
    const msg = await within(answer, 'late')
    if (msg.ok === false) {
      const reason = typeof msg.reason === 'string' ? msg.reason : 'failed'
      if (reason === 'broken') kill('broken')
      throw pdfFailure(reason)
    }
    return msg
  }

  return {
    // { name, pages } of the PDF at `path`, opened in a worker; one opened before is let go
    async open(path, name) {
      const msg = await request({ type: 'open', path, name })
      return { name: msg.name, pages: msg.pages }
    },
    // A page's picture: { width, height, data } with `data` the JPEG in base64
    async page(page) {
      const msg = await request({ type: 'page', page })
      return { width: msg.width, height: msg.height, data: msg.data }
    },
    // Presenting stopped (or this window lost the document): the worker goes
    close() {
      return kill('stopped')
    },
    get running() {
      return ready !== null
    }
  }
}
