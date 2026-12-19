// The pipe to the worker. App messages are JSON { type } both ways; the updater's legacy
// plain strings ('updating', 'updated', 'Hello from worker') go to onLegacy listeners.
import { report } from './safe.js'

const bridge = window.bridge
const decoder = new TextDecoder('utf-8')
// What comes from the worker holds messages, transcripts and, on 'new-words' and 'words',
// the 24 recovery words, so the console gets only each message's type. Full payloads (still
// without the words) only with the dev switch CAPY_LOG_IPC=1, which the e2e harnesses set
const verbose = bridge.logIpc === true
const SECRET = new Set(['words', 'new-words', 'wordlist'])
// A call's frames come 50 a second from each person in it, so the console never parses one
// again: it says nothing of them, or only their type with the dev switch (the e2e counts them)
const MEDIA = ['{"type":"audio"', '{"type":"video"']

export const WORKER = '/workers/main.js'

const listeners = new Map() // type -> Set of functions
const legacyListeners = new Set()
const anyListeners = new Set()

// What a view says before the worker is up waits for it: main takes a worker's messages only once
// it has spawned it, and a write before that fails ("No handler registered"). Main's answer to
// startWorker (or the worker's first frame) sends them, in order. A write that fails anyway (the
// worker gone) is dropped: there's nobody to tell, and it mustn't surface as an error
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

// Each listener on its own: one that throws, or whose promise rejects (a peer's record of a
// shape it didn't expect), never keeps the others from the message nor reaches the IPC callback.
// Its error goes to the window's error log once per kind (safe.js: js/errors.js hears
// reportError as an 'error' event), and the next listener runs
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
  // A window opened again finds the worker running (macOS keeps it when the window closes): it
  // won't say hello or who uses the device again unless asked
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
    } catch {} // the log line is not worth the frame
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

// What the console shows of a frame: its type, or with the dev switch all of it, never words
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
