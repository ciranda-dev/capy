// Hostile records for fuzzing what the renderer draws from peers: a valid record, mutated by a
// seeded random generator so a failure says its seed and comes back the same. `json` keeps to
// what a worker frame can carry (JSON); without it, values no frame carries also come (a getter
// that throws, a Proxy that throws on every read), for functions called directly.

// mulberry32: small, fast, and the same numbers for the same seed everywhere
function random(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (n) => Math.floor(next() * n),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p
  }
}

const HUGE = 'x'.repeat(200000)

// Values a modified app (or a bug) can put where anything else was expected
function hostileValue(r, json = true) {
  const values = [
    null,
    0,
    -1,
    1.5,
    -0,
    1e308,
    -1e308,
    Number.MAX_SAFE_INTEGER + 2,
    '',
    ' ',
    'NaN',
    '2026-13-45T99:99',
    '<img src=x onerror=alert(1)>',
    '__proto__',
    'constructor',
    'toString',
    'hasOwnProperty',
    '‮\u0000\ud800',
    '🦫'.repeat(500),
    HUGE,
    true,
    false,
    {},
    [],
    [null],
    [[[]]],
    [{}],
    { a: { b: null } },
    { length: -1 },
    { __proto__: null, toString: 'nope' },
    Array.from({ length: 2000 }, (_, i) => i)
  ]
  if (!json) {
    values.push(
      undefined,
      NaN,
      Infinity,
      -Infinity,
      Symbol('x'),
      () => {},
      10n,
      new Date(NaN),
      throwingObject(),
      throwingProxy(),
      Object.create(null)
    )
  }
  return r.pick(values)
}

function throwingObject() {
  const value = {}
  for (const key of ['id', 'key', 'text', 'name', 'at', 'length', 'title', 'items']) {
    Object.defineProperty(value, key, {
      enumerable: true,
      get() {
        throw new Error('hostile getter')
      }
    })
  }
  return value
}

function throwingProxy() {
  return new Proxy(
    {},
    {
      get(target, key) {
        if (key === Symbol.toPrimitive || key === 'then') return undefined
        throw new Error('hostile proxy')
      },
      ownKeys() {
        throw new Error('hostile proxy keys')
      }
    }
  )
}

// A copy of `value` with some of its parts swapped for hostile ones, some dropped, some
// repeated, and keys added that no app sends. `rate` is how often a part is touched
function mutate(value, r, { json = true, rate = 0.25, depth = 0 } = {}) {
  if (depth > 6) return value
  if (r.chance(rate / (depth + 1))) return hostileValue(r, json)
  if (Array.isArray(value)) {
    const out = value.map((item) => mutate(item, r, { json, rate, depth: depth + 1 }))
    if (r.chance(0.2)) out.push(hostileValue(r, json))
    if (r.chance(0.1) && out.length) out.splice(r.int(out.length), 1)
    if (r.chance(0.05) && out.length) out.push(...out) // the same ids twice
    return out
  }
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, inner] of Object.entries(value)) {
      if (r.chance(0.05)) continue // a field left out
      out[key] = mutate(inner, r, { json, rate, depth: depth + 1 })
    }
    if (r.chance(0.1)) out[r.pick(['__proto__', 'constructor', 'extra', 'type'])] = hostileValue(r)
    return out
  }
  return value
}

module.exports = { random, mutate, hostileValue }
