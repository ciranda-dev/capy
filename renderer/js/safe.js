// Nothing in the app may crash, freeze or leave a dead screen because one thing threw. This is
// the small kit the call, the notes and the schedule use for it: run a piece of code so that a
// throw (or a rejected promise) is reported once and the caller goes on. `reportError` is the
// browser's own global: the window's 'error' listeners (errors.js) capture it for a bug report.
// The same error is reported once per kind, never once per frame or per second.
const seen = new Set()
const MAX_KINDS = 100

// Reports `err` the first time that kind of error (name and message) is seen
export function report(err) {
  const kind = String(err?.name || 'Error') + ': ' + String(err?.message ?? err)
  if (seen.has(kind) || seen.size >= MAX_KINDS) return false
  seen.add(kind)
  try {
    if (typeof globalThis.reportError === 'function') globalThis.reportError(err)
    else console.error(err)
  } catch {}
  return true
}

// Runs fn(): its value, or `fallback` after reporting what it threw
export function attempt(fn, fallback) {
  try {
    return fn()
  } catch (err) {
    report(err)
    return fallback
  }
}

// fn wrapped so that a throw is reported once and swallowed: for listeners, timers, callbacks
export function safely(fn) {
  return function (...args) {
    try {
      const result = fn.apply(this, args)
      // an async function's rejection is the same kind of failure
      if (result && typeof result.then === 'function') return result.then(undefined, report)
      return result
    } catch (err) {
      report(err)
      return undefined
    }
  }
}

// A promise that never rejects: what went wrong is reported once and `fallback` stands in
export function settle(promise, fallback) {
  return Promise.resolve(promise).then(undefined, (err) => {
    report(err)
    return fallback
  })
}

// Rejects after `ms` with `message` if `promise` has not settled: for a reply that may never
// come, so a screen waiting on it does not wait for ever
export function within(promise, ms, message = 'Timed out') {
  let timer = null
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

// One list a peer's records fill: each item drawn by draw(item, index), and an item that throws
// gives fallback(item, index) in its place (nothing when there is none), reported once per kind.
// The rest of the list still draws. `items` that isn't an array (a peer's null, an object) is an
// empty list
export function each(items, draw, fallback = null) {
  const out = []
  if (!Array.isArray(items)) return out
  for (let i = 0; i < items.length; i++) {
    let drawn
    try {
      drawn = draw(items[i], i)
    } catch (err) {
      report(err)
      drawn = fallback ? attempt(() => fallback(items[i], i), null) : null
    }
    if (drawn === null || drawn === undefined || drawn === false) continue
    if (Array.isArray(drawn)) out.push(...drawn)
    else out.push(drawn)
  }
  return out
}

// What a peer sent as a list, or [] when it isn't one
export function listOf(value) {
  return Array.isArray(value) ? value : []
}

// A finite number, or `fallback` (NaN, Infinity, a string, an object from a peer)
export function numberOf(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

// Text of at most `max` characters: a peer's number, object or null becomes '' (or its string,
// for a number), never "[object Object]" and never a megabyte in a line
export function textOf(value, max = 2000) {
  if (typeof value === 'string') return value.length > max ? value.slice(0, max) + '…' : value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

// Test hook: forget what was reported
export function resetReported() {
  seen.clear()
}
