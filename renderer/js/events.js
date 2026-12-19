import { report } from './safe.js'

const listeners = new Map()

export function on(name, fn) {
  if (!listeners.has(name)) listeners.set(name, new Set())
  listeners.get(name).add(fn)
  return () => listeners.get(name).delete(fn)
}

export function emit(name, data) {
  for (const fn of listeners.get(name) || []) {
    try {
      const result = fn(data)
      if (result && typeof result.then === 'function') result.then(undefined, report)
    } catch (err) {
      report(err)
    }
  }
}
