import { report } from './safe.js'

const bridge = window.bridge
const decoder = new TextDecoder('utf-8')
const verbose = bridge.logIpc === true
const SECRET = new Set(['words', 'new-words', 'wordlist'])
const MEDIA = ['{"type":"audio"', '{"type":"video"']

export const WORKER = '/workers/main.js'

const listeners = new Map()
const legacyListeners = new Set()
const anyListeners = new Set()

let up = false
const waiting = []

export function send(type, payload = {}) {
  const data = JSON.stringify({ type, ...payload })
  if (!up) {
    waiting.push(data)
    return Promise.resolve(false)
  }
  return write(data)
}

function write(data) {
  return Promise.resolve(bridge.writeWorkerIPC(WORKER, data)).catch(() => false)
}

export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set())
  listeners.get(type).add(fn)
  return () => listeners.get(type).delete(fn)
}

export function once(type, filter = () => true) {
  return new Promise((resolve) => {
    const off = on(type, (message) => {
      if (!filter(message)) return
      off()
      resolve(message)
    })
  })
}

export function onLegacy(fn) {
  legacyListeners.add(fn)
  return () => legacyListeners.delete(fn)
}

export function onAny(fn) {
  anyListeners.add(fn)
  return () => anyListeners.delete(fn)
}

function flush() {
  if (up) return
  up = true
  for (const data of waiting.splice(0)) write(data)
}

function call(fn, value) {
  try {
    const result = fn(value)
    if (result && typeof result.then === 'function') result.then(undefined, report)
  } catch (err) {
    report(err)
  }
}

function dispatch(text) {
  flush()
  for (const fn of [...anyListeners]) call(fn, text)
  let message = null
  try {
    message = JSON.parse(text)
  } catch {}
  if (message === null || typeof message !== 'object') {
    for (const fn of [...legacyListeners]) call(fn, text)
    return
  }
  for (const fn of [...(listeners.get(message.type) || [])]) call(fn, message)
}

export function start({ onExit } = {}) {
  Promise.resolve(bridge.startWorker(WORKER)).then(
    (started) => {
      if (!started) return
      flush()
      if (started === 'running') send('attach')
    },
    () => {}
  )
  const offStdout = bridge.onWorkerStdout(WORKER, (data) => {
    console.log('worker stdout', '[', WORKER, ']:', decoder.decode(data))
  })
  const offStderr = bridge.onWorkerStderr(WORKER, (data) => {
    console.error('worker stderr', '[', WORKER, ']:', decoder.decode(data))
  })
  const offIpc = bridge.onWorkerIPC(WORKER, (data) => {
    const text = decoder.decode(data)
    try {
      const media = MEDIA.find((start) => text.startsWith(start))
      if (!media) console.log('worker ipc', '[', WORKER, ']:', logged(text))
      else if (verbose) console.log('worker ipc', '[', WORKER, ']:', media + '}')
    } catch {}
    dispatch(text)
  })
  const offExit = bridge.onWorkerExit(WORKER, (code) => {
    console.log('Worker exited with code', code)
    if (onExit) onExit(code)
    offStdout()
    offStderr()
    offIpc()
    offExit()
  })
}

export function logged(text, full = verbose) {
  let message = null
  try {
    message = JSON.parse(text)
  } catch {}
  if (message === null || typeof message !== 'object') return full ? text : '(text)'
  const type = typeof message.type === 'string' ? message.type : '(' + typeof message.type + ')'
  if (!full) return type
  if (SECRET.has(message.type)) return JSON.stringify({ type: message.type, words: '[hidden]' })
  return text
}

export function hello() {
  return bridge.writeWorkerIPC(WORKER, 'Hello from renderer')
}
