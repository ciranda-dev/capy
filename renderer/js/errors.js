// The error log: what went wrong on this device, for a bug report. It keeps the newest 30 errors of this version, redacted as they come in,
// in this window's localStorage only; an update clears the older ones at boot. Nothing leaves until someone sends a report, and the worker redacts it
// again then, with what it knows (the 24 words, names, rooms).
// It hears the window's errors and unhandled rejections, a worker that exits on its own (with the tail of its stderr), an error a worker survived,
// the main process's uncaught errors, and a peer the worker couldn't reach ('network-trouble' from workers/lib/network.js, at most one every few minutes).
// While a secure room is open it hears nothing.
import * as bus from './bus.js'

const bridge = window.bridge
const KEY = 'capy:errors'
const MAX = 30
const APP = String(bridge.pkg?.()?.version || '') // the version these errors belong to
const TAIL = 4000 // characters of a worker's stderr kept
const WORKERS = { '/workers/main.js': 'worker', '/workers/qvac.js': 'ai-worker' }
const decoder = new TextDecoder('utf-8')

let entries = load()
const listeners = new Set()
const tails = new Map() // worker -> the end of its stderr
let closing = false

// The patterns the worker's redact.js uses that need nothing from it: links, e-mail
// addresses, paths outside the app's code, keys and base64
const APP_DIRS = ['renderer', 'workers', 'electron', 'node_modules', 'spec', 'scripts']
function redact(text) {
  return String(text ?? '')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>()\]]*/gi, (match) =>
      /^file:/i.test(match) ? codePath(match.replace(/^file:\/*/i, '/')) : '[link]'
    )
    .replace(/[^\s'"<>@()/\\[\]]+@[^\s'"<>@()/\\[\]]+\.[a-z]{2,}/gi, '[email]')
    .replace(/(?<![\w.@-])(?:~|[A-Za-z]:)?(?:[/\\][^\s/\\'"`()<>:,;]+){2,}[/\\]?/g, codePath)
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, '[ip]')
    .replace(/\b[0-9a-f]{32,}\b/gi, '[key]')
    .replace(/\b[ybndrfg8ejkmcpqxot1uwisza345h769]{40,}\b/g, '[key]')
    .replace(/[A-Za-z0-9+/_-]{40,}={0,2}/g, (match) =>
      /\d.*\d.*\d.*\d/.test(match) && /[A-Z].*[A-Z].*[A-Z].*[A-Z]/.test(match) ? '[data]' : match
    )
}

function codePath(match) {
  const parts = match.split(/[/\\]/)
  const at = parts.findIndex((part) => APP_DIRS.includes(part))
  return at === -1 ? '[path]' : parts.slice(at).join('/')
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '[]')
    if (!Array.isArray(saved)) return []
    // After an update the log starts over: an error of an older version (or an entry with no version) must not head the next report
    return saved.filter((entry) => entry && entry.app === APP).slice(-MAX)
  } catch {
    return []
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries))
  } catch {}
}

// A secure room is on screen (chat/secure.js marks the page)
export function secureOpen() {
  return document.documentElement.classList.contains('is-secure')
}

// One thing that went wrong: { source, message, stack?, code?, stderr? }. The same message
// again soon after counts up instead of filling the log
export function capture(entry) {
  if (closing || secureOpen()) return
  const clean = {
    source: entry.source,
    app: APP,
    at: entry.at || Date.now(),
    message: redact(entry.message).slice(0, 600)
  }
  if (entry.stack) clean.stack = redact(entry.stack).slice(0, 2000)
  if ('code' in entry) clean.code = entry.code
  if (Number.isSafeInteger(entry.count) && entry.count > 1) clean.count = entry.count
  if (entry.stderr) clean.stderr = redact(entry.stderr).slice(-TAIL)
  const last = entries[entries.length - 1]
  if (last && last.source === clean.source && last.message === clean.message) {
    if (clean.at - last.at < 10000) {
      last.count = (last.count || 1) + 1
      last.at = clean.at
      save()
      for (const fn of listeners) fn(last)
      return
    }
  }
  entries.push(clean)
  if (entries.length > MAX) entries = entries.slice(-MAX)
  save()
  for (const fn of listeners) fn(clean)
}

export function list() {
  return entries.map((entry) => ({ ...entry }))
}

export function clear() {
  entries = []
  save()
}

function workerError(source, e) {
  return {
    source,
    at: Number.isFinite(e.at) ? e.at : Date.now(),
    message: `${e.kind || 'error'}: ${e.message}`,
    stack: typeof e.stack === 'string' ? e.stack : undefined,
    count: e.count
  }
}

export function onError(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// app.js calls it once at boot
export function start() {
  window.addEventListener('error', (event) => {
    capture({
      source: 'window',
      message: event.message || String(event.error),
      stack: event.error?.stack
    })
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    capture({
      source: 'promise',
      message: reason?.message ?? String(reason),
      stack: reason?.stack
    })
  })
  bridge.onAppClosing?.(() => {
    closing = true
  })
  for (const [specifier, source] of Object.entries(WORKERS)) {
    bridge.onWorkerStderr(specifier, (data) => {
      const text = (tails.get(specifier) || '') + decoder.decode(data)
      tails.set(specifier, text.slice(-TAIL))
    })
    bridge.onWorkerExit(specifier, (code) => {
      if (code === 0) return
      capture({
        source,
        message: source === 'worker' ? 'The worker stopped' : 'The AI worker stopped',
        code: code ?? null,
        stderr: tails.get(specifier) || ''
      })
    })
  }
  bridge.onMainError?.((entry) => capture(entry))
  // An error nobody caught in a worker, which no longer ends it: the main one says it on the bus, the AI one on its own pipe ({ t: 'worker-error' })
  bus.on('worker-error', (e) => capture(workerError('worker', e)))
  bridge.onWorkerIPC('/workers/qvac.js', (data) => {
    if (data.length > 8000) return
    const text = decoder.decode(data)
    if (!text.startsWith('{"t":"worker-error"')) return
    try {
      capture(workerError('ai-worker', JSON.parse(text)))
    } catch {}
  })
  bus.on('network-trouble', (trouble) => {
    capture({ source: 'network', at: trouble.at, message: trouble.message })
  })
  // An update's download that stopped: one entry per stall, numbers only
  bus.on('update-stall', (s) => {
    const n = (v) => (Number.isFinite(v) ? Math.round(v) : 0)
    const steps = (Array.isArray(s.steps) ? s.steps : []).filter((x) => /^[a-z]+$/.test(x))
    capture({
      source: 'update',
      at: s.at,
      message:
        `Update download stalled: ${n(s.seconds)} s, ${n(s.peers)} peers, ${n(s.bytes)} bytes, ` +
        `steps ${steps.join('>') || 'none'}, rounds ${n(s.rounds)}, dropped ${n(s.dropped)}, ` +
        `worked ${/^[a-z]+$/.test(s.worked || '') ? s.worked : 'not yet'}`
    })
  })
  // What the main process caught before this window was listening
  bridge.mainErrors?.().then((early) => {
    for (const entry of early || []) {
      if (!entries.some((known) => known.at === entry.at && known.source === 'main')) capture(entry)
    }
  })
}
