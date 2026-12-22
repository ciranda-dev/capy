export const PDF_WORKER = '/workers/pdf.js'
export const DEADLINE = 5000
export const STARTUP = 15000
// a page's text waits behind the pages being drawn, and a late one only goes without
export const TEXT_DEADLINE = 15000

export function pdfFailure(reason) {
  const err = new Error('PDF: ' + reason)
  err.reason = reason
  return err
}

export const LOST = new Set(['late', 'broken', 'exited'])

export function createPdfWorker({
  bridge,
  deadline = DEADLINE,
  startup = STARTUP,
  timers = globalThis
}) {
  const decoder = new TextDecoder('utf-8')
  let ready = null
  let onReady = null
  let stopping = null
  let next = 1
  const waiting = new Map()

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
  bridge.onWorkerExit(PDF_WORKER, () => {
    if (!stopping) drop('exited')
  })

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

  function within(promise, reason, ms = deadline, fatal = true) {
    return new Promise((resolve, reject) => {
      const timer = timers.setTimeout(() => {
        reject(pdfFailure(reason))
        if (fatal) kill(reason)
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
      ready.catch(() => {})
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

  async function request(message, { ms = deadline, fatal = true } = {}) {
    const hello = await start()
    if (hello.available !== true) throw pdfFailure('unavailable')
    const id = next++
    const answer = new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject, timer: null })
      Promise.resolve(bridge.writeWorkerIPC(PDF_WORKER, JSON.stringify({ ...message, id }))).catch(
        () => {}
      )
    })
    const msg = await within(answer, 'late', ms, fatal)
    if (msg.ok === false) {
      const reason = typeof msg.reason === 'string' ? msg.reason : 'failed'
      if (reason === 'broken') kill('broken')
      throw pdfFailure(reason)
    }
    return msg
  }

  return {
    async open(path, name) {
      const msg = await request({ type: 'open', path, name })
      return { name: msg.name, pages: msg.pages }
    },
    async page(page) {
      const msg = await request({ type: 'page', page })
      return { width: msg.width, height: msg.height, data: msg.data }
    },
    async text(page) {
      const msg = await request({ type: 'text', page }, { ms: TEXT_DEADLINE, fatal: false })
      return typeof msg.text === 'string' ? msg.text : ''
    },
    close() {
      return kill('stopped')
    },
    get running() {
      return ready !== null
    }
  }
}
