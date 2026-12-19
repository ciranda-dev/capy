// What the "Open this link?" dialog says of an address: its host as the browser will ask for it,
// and whether that host is one a lookalike site would use. The URL parser writes a host with
// letters outside A-Z in punycode ("xn--pple-43d.com" for "аpple.com", whose first letter is
// Cyrillic), so the host shown is always the real one; decoded, it says what it pretends to read
// as, and a label mixing alphabets (Latin with Cyrillic or Greek, say) is the usual trick. Pure,
// no imports: test/link-host.js runs it.

// { host, href, shown, punycode, mixed } for an http or https address, or null. `shown` is the host
// decoded (as it reads), `punycode` whether any label is written in punycode, `mixed` whether a
// label mixes the letters of different alphabets
export function describeLink(href) {
  let url
  try {
    url = new URL(href)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  const host = url.hostname
  if (!host) return null
  const labels = host.split('.')
  const decoded = labels.map((label) =>
    /^xn--/i.test(label) ? decodeLabel(label.slice(4)) : label
  )
  const punycode = labels.some((label) => /^xn--/i.test(label))
  const shown = decoded.every((label) => label !== null) ? decoded.join('.') : host
  const mixed = decoded.some((label) => label !== null && mixesScripts(label))
  return { host, href: url.href, shown, punycode, mixed }
}

// Whether opening it should always ask, whatever "Don't ask again" said: a lookalike's host
export function looksLikeAnother(info) {
  return !!info && (info.punycode || info.mixed)
}

// The alphabets a label's letters come from. Han, Hiragana and Katakana are one (Japanese writes
// them together), as Han and Hangul are (Korean); digits and hyphens belong to none
const SCRIPTS = [
  ['latin', /\p{Script=Latin}/u],
  ['cyrillic', /\p{Script=Cyrillic}/u],
  ['greek', /\p{Script=Greek}/u],
  ['armenian', /\p{Script=Armenian}/u],
  ['georgian', /\p{Script=Georgian}/u],
  ['hebrew', /\p{Script=Hebrew}/u],
  ['arabic', /\p{Script=Arabic}/u],
  ['cherokee', /\p{Script=Cherokee}/u],
  ['cjk', /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u],
  ['thai', /\p{Script=Thai}/u],
  ['devanagari', /\p{Script=Devanagari}/u]
]

export function mixesScripts(label) {
  const seen = new Set()
  for (const char of String(label)) {
    if (!/\p{L}/u.test(char)) continue
    const script = SCRIPTS.find(([, test]) => test.test(char))
    seen.add(script ? script[0] : 'other')
    if (seen.size > 1) return true
  }
  return false
}

// RFC 3492's decoding of one label's punycode (what follows "xn--"), or null when it isn't valid
const BASE = 36
const T_MIN = 1
const T_MAX = 26
const SKEW = 38
const DAMP = 700
const INITIAL_BIAS = 72
const INITIAL_N = 128
const MAX_CODE = 0x10ffff

function adapt(delta, points, first) {
  delta = first ? Math.floor(delta / DAMP) : delta >> 1
  delta += Math.floor(delta / points)
  let k = 0
  while (delta > ((BASE - T_MIN) * T_MAX) >> 1) {
    delta = Math.floor(delta / (BASE - T_MIN))
    k += BASE
  }
  return k + Math.floor(((BASE - T_MIN + 1) * delta) / (delta + SKEW))
}

function digitOf(code) {
  if (code >= 0x30 && code <= 0x39) return code - 22 // 0-9 → 26-35
  if (code >= 0x41 && code <= 0x5a) return code - 0x41
  if (code >= 0x61 && code <= 0x7a) return code - 0x61
  return BASE
}

export function decodeLabel(input) {
  if (typeof input !== 'string' || input.length === 0 || input.length > 63) return null
  const output = []
  const cut = input.lastIndexOf('-')
  for (let j = 0; j < Math.max(cut, 0); j++) {
    const code = input.charCodeAt(j)
    if (code >= 0x80) return null
    output.push(code)
  }
  let n = INITIAL_N
  let bias = INITIAL_BIAS
  let i = 0
  for (let at = cut > 0 ? cut + 1 : 0; at < input.length;) {
    const old = i
    for (let w = 1, k = BASE; ; k += BASE) {
      if (at >= input.length) return null
      const digit = digitOf(input.charCodeAt(at++))
      if (digit >= BASE) return null
      i += digit * w
      if (i > MAX_CODE * 64) return null
      const threshold = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias
      if (digit < threshold) break
      w *= BASE - threshold
    }
    const points = output.length + 1
    bias = adapt(i - old, points, old === 0)
    n += Math.floor(i / points)
    i %= points
    if (n > MAX_CODE) return null
    output.splice(i++, 0, n)
  }
  try {
    return String.fromCodePoint(...output)
  } catch {
    return null
  }
}
