const seen = new Set()
const MAX_KINDS = 100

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

export function attempt(fn, fallback) {
  try {
    return fn()
  } catch (err) {
    report(err)
    return fallback
  }
}

export function safely(fn) {
  return function (...args) {
    try {
      const result = fn.apply(this, args)
      if (result && typeof result.then === 'function') return result.then(undefined, report)
      return result
    } catch (err) {
      report(err)
      return undefined
    }
  }
}

export function settle(promise, fallback) {
  return Promise.resolve(promise).then(undefined, (err) => {
    report(err)
    return fallback
  })
}

export function within(promise, ms, message = 'Timed out') {
  let timer = null
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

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

export function listOf(value) {
  return Array.isArray(value) ? value : []
}

export function numberOf(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function textOf(value, max = 2000) {
  if (typeof value === 'string') return value.length > max ? value.slice(0, max) + '…' : value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

export function resetReported() {
  seen.clear()
}
