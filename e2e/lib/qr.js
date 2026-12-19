// Reading a QR code back from the window's pixels, with nothing installed: the e2e's own
// reader, written apart from the app's encoder (workers/lib/qr.js) so it checks it. It finds
// the code's element on the page, samples one pixel block per module from capturePage(), and
// decodes the grid the way ISO/IEC 18004 lays it out (after Project Nayuki's QR Code generator,
// read in reverse): format bits, unmasking, the zigzag of codewords, de-interleaving, a
// Reed-Solomon check of every block and byte mode. A block that fails its check is corrected as a
// scanner corrects it (syndromes, Berlekamp-Massey, Chien search, Forney), up to half its error
// correction codewords, and `corrected` says how many codewords that took (the capybara in the
// middle of the invite's code hides a few); one past that budget throws.
//
//   const { readQr } = require('../lib/qr')
//   const { text, version, level, size } = await readQr(h.win, 'svg.trust-qr__code')
//
// Only byte mode (what the app writes); throws when the grid isn't a QR code it can read.

// Per error correction level (L, M, Q, H) and version 1-40: ECC codewords per block, and blocks
const ECC_PER_BLOCK = [
  [
    -1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30,
    30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30
  ],
  [
    -1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28,
    28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28
  ],
  [
    -1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30,
    30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30
  ],
  [
    -1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30
  ]
]
const BLOCKS = [
  [
    -1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14,
    15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25
  ],
  [
    -1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23,
    25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49
  ],
  [
    -1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34,
    34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68
  ],
  [
    -1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35,
    37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81
  ]
]
const LEVELS = ['L', 'M', 'Q', 'H']
const FORMAT_LEVEL = [1, 0, 3, 2] // the two format bits of L, M, Q and H

// The QR code drawn by `selector` (an <svg>, <canvas> or <img> with `quiet` modules of light
// around the code) as the screen shows it: { text, version, level, mask, size, rows }
async function readQr(win, selector, { quiet = 4 } = {}) {
  const contents = win.webContents
  const box = await contents.executeJavaScript(
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)})
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height, inner: window.innerWidth }
    })()`,
    true
  )
  if (!box || box.width < 10) throw new Error(`no QR code at ${selector}`)
  const image = await contents.capturePage()
  const { width, height } = image.getSize()
  const scale = width / box.inner
  const bitmap = image.toBitmap() // BGRA on macOS and Windows, RGBA elsewhere: both fine for grey
  const grey = (px, py) => {
    const x = Math.min(width - 1, Math.max(0, Math.round(px)))
    const y = Math.min(height - 1, Math.max(0, Math.round(py)))
    const i = (y * width + x) * 4
    return (bitmap[i] + bitmap[i + 1] + bitmap[i + 2]) / 3
  }
  // How many modules wide: tried from what the element's size gives, as a QR size (21 + 4n)
  const rows = sample(box, scale, grey, quiet)
  return { ...decode(rows), rows: rows.map((row) => row.map(Number).join('')) }
}

// The grid of modules: the element is (size + 2 * quiet) modules wide; each module is the mean
// of a small block at its centre, dark below the midpoint of the code's darkest and lightest
function sample(box, scale, grey, quiet) {
  let best = null
  for (let size = 21; size <= 177; size += 4) {
    const total = size + quiet * 2
    const module = (box.width * scale) / total
    if (module < 1.5) break
    const at = (mx, my) => {
      const cx = (box.x + 0) * scale + (quiet + mx + 0.5) * module
      const cy = (box.y + 0) * scale + (quiet + my + 0.5) * module
      const r = Math.max(0, Math.floor(module / 4))
      let sum = 0
      let n = 0
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          sum += grey(cx + dx, cy + dy)
          n++
        }
      }
      return sum / n
    }
    const values = []
    let lo = 255
    let hi = 0
    for (let y = 0; y < size; y++) {
      const row = []
      for (let x = 0; x < size; x++) {
        const v = at(x, y)
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
        row.push(v)
      }
      values.push(row)
    }
    const mid = (lo + hi) / 2
    const grid = values.map((row) => row.map((v) => v < mid))
    if (hasFinders(grid)) {
      best = grid
      break
    }
  }
  if (!best) throw new Error('no QR finder patterns where the code is drawn')
  return best
}

// The three finder patterns (7x7: a dark ring, a light ring, a dark 3x3) in their corners
function hasFinders(grid) {
  const size = grid.length
  const finder = (ox, oy) => {
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const d = Math.max(Math.abs(x - 3), Math.abs(y - 3))
        if (grid[oy + y][ox + x] !== (d !== 2)) return false
      }
    }
    return true
  }
  return finder(0, 0) && finder(size - 7, 0) && finder(0, size - 7)
}

// A grid of booleans (true = dark), without the quiet zone -> { text, version, level, mask, size }
function decode(grid) {
  const size = grid.length
  const version = (size - 17) / 4
  if (!Number.isInteger(version) || version < 1 || version > 40) throw new Error('not a QR size')
  const { level, mask } = formatOf(grid)
  const fixed = functionModules(version)

  // The codewords, in the zigzag the encoder wrote them in, unmasked
  const bits = []
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vert : vert
        if (fixed[y][x]) continue
        bits.push(grid[y][x] !== masked(mask, x, y))
      }
    }
  }
  const raw = Math.floor(rawModules(version) / 8)
  const codewords = []
  for (let i = 0; i < raw; i++) {
    let byte = 0
    for (let b = 0; b < 8; b++) byte = (byte << 1) | (bits[i * 8 + b] ? 1 : 0)
    codewords.push(byte)
  }

  // De-interleave into blocks, check each block's Reed-Solomon codewords, keep the data
  const blocks = BLOCKS[level][version]
  const eccLength = ECC_PER_BLOCK[level][version]
  const shortBlocks = blocks - (raw % blocks)
  const shortLength = Math.floor(raw / blocks)
  const lists = []
  for (let i = 0; i < blocks; i++) lists.push([])
  let k = 0
  for (let i = 0; i < shortLength + 1; i++) {
    for (let j = 0; j < blocks; j++) {
      if (i === shortLength - eccLength && j < shortBlocks) continue // short blocks' gap
      if (k < codewords.length) lists[j].push(codewords[k++])
    }
  }
  const divisor = rsDivisor(eccLength)
  const data = []
  let corrected = 0
  lists.forEach((list, j) => {
    const dataLength = list.length - eccLength
    let block = list.slice(0, dataLength)
    const ecc = list.slice(dataLength)
    const want = rsRemainder(block, divisor)
    if (want.some((value, i) => value !== ecc[i])) {
      const fixed = rsCorrect(list, eccLength)
      if (!fixed) throw new Error(`block ${j} fails its Reed-Solomon check past what it corrects`)
      corrected += fixed.count
      block = fixed.codewords.slice(0, dataLength)
    }
    data.push(...block)
  })

  // Byte mode: 0100, the length (8 bits up to version 9, else 16), the bytes
  let at = 0
  const read = (n) => {
    let value = 0
    for (let i = 0; i < n; i++) {
      const byte = data[(at + i) >>> 3]
      value = (value << 1) | ((byte >>> (7 - ((at + i) & 7))) & 1)
    }
    at += n
    return value
  }
  const mode = read(4)
  if (mode !== 0b0100) throw new Error('not byte mode: ' + mode.toString(2))
  const length = read(version < 10 ? 8 : 16)
  if (at + length * 8 > data.length * 8) throw new Error('the length runs past the data')
  const bytes = []
  for (let i = 0; i < length; i++) bytes.push(read(8))
  const text = Buffer.from(bytes).toString('utf8')
  return { text, version, level: LEVELS[level], mask, size, corrected }
}

// The level and mask of both copies of the format bits, as the nearest valid pattern
function formatOf(grid) {
  const size = grid.length
  let first = 0
  for (let i = 0; i <= 5; i++) first |= bit(grid, 8, i) << i
  first |= bit(grid, 8, 7) << 6
  first |= bit(grid, 8, 8) << 7
  first |= bit(grid, 7, 8) << 8
  for (let i = 9; i < 15; i++) first |= bit(grid, 14 - i, 8) << i
  let second = 0
  for (let i = 0; i < 8; i++) second |= bit(grid, size - 1 - i, 8) << i
  for (let i = 8; i < 15; i++) second |= bit(grid, 8, size - 15 + i) << i
  let best = null
  for (let level = 0; level < 4; level++) {
    for (let mask = 0; mask < 8; mask++) {
      const want = formatBits(FORMAT_LEVEL[level], mask)
      const distance = Math.min(popcount(want ^ first), popcount(want ^ second))
      if (!best || distance < best.distance) best = { level, mask, distance }
    }
  }
  if (best.distance > 3) throw new Error('no readable format bits')
  return best
}

function formatBits(levelBits, mask) {
  const data = (levelBits << 3) | mask
  let rem = data
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  return ((data << 10) | rem) ^ 0x5412
}

function bit(grid, x, y) {
  return grid[y][x] ? 1 : 0
}

function popcount(n) {
  let count = 0
  while (n) {
    count += n & 1
    n >>>= 1
  }
  return count
}

function masked(mask, x, y) {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0
    case 1:
      return y % 2 === 0
    case 2:
      return x % 3 === 0
    case 3:
      return (x + y) % 3 === 0
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
  }
}

// Which modules hold no data: finders with their separators and the format bits, timing,
// alignment patterns, the version blocks (7 and up) and the dark module
function functionModules(version) {
  const size = version * 4 + 17
  const fixed = []
  for (let y = 0; y < size; y++) fixed.push(new Array(size).fill(false))
  const fill = (x0, y0, w, h) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) fixed[y][x] = true
  }
  fill(0, 0, 9, 9)
  fill(size - 8, 0, 8, 9)
  fill(0, size - 8, 9, 8)
  fill(6, 0, 1, size)
  fill(0, 6, size, 1)
  const align = alignmentPositions(version)
  const n = align.length
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue
      fill(align[i] - 2, align[j] - 2, 5, 5)
    }
  }
  if (version >= 7) {
    fill(size - 11, 0, 3, 6)
    fill(0, size - 11, 6, 3)
  }
  return fixed
}

function alignmentPositions(version) {
  if (version === 1) return []
  const size = version * 4 + 17
  const count = Math.floor(version / 7) + 2
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2
  const result = [6]
  for (let pos = size - 7; result.length < count; pos -= step) result.splice(1, 0, pos)
  return result
}

function rawModules(version) {
  let result = (16 * version + 128) * version + 64
  if (version >= 2) {
    const count = Math.floor(version / 7) + 2
    result -= (25 * count - 10) * count - 55
    if (version >= 7) result -= 36
  }
  return result
}

function rsDivisor(degree) {
  const result = new Array(degree).fill(0)
  result[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMultiply(result[j], root)
      if (j + 1 < result.length) result[j] ^= result[j + 1]
    }
    root = gfMultiply(root, 0x02)
  }
  return result
}

function rsRemainder(data, divisor) {
  const result = divisor.map(() => 0)
  for (const byte of data) {
    const factor = byte ^ result.shift()
    result.push(0)
    divisor.forEach((coef, i) => (result[i] ^= gfMultiply(coef, factor)))
  }
  return result
}

// A block's codewords (data then error correction, the first the highest power) corrected as a
// scanner does: { codewords, count } with count the codewords that changed, or null when it holds
// more errors than its error correction codewords can fix (half of them). The code's generator
// has the roots a^0 .. a^(n-1) (rsDivisor), so the syndromes are c(a^0) .. c(a^(n-1))
function rsCorrect(codewords, eccLength) {
  const n = codewords.length
  const evalAt = (x) => codewords.reduce((sum, c) => gfMultiply(sum, x) ^ c, 0)
  const syndromes = []
  for (let i = 0; i < eccLength; i++) syndromes.push(evalAt(gfPow(2, i)))
  if (syndromes.every((s) => s === 0)) return { codewords: codewords.slice(), count: 0 }
  // Berlekamp-Massey: the error locator, lowest power first, locator[0] = 1
  let locator = [1]
  let previous = [1]
  let errors = 0
  let shift = 1
  let last = 1
  for (let k = 0; k < eccLength; k++) {
    let delta = syndromes[k]
    for (let i = 1; i <= errors; i++) delta ^= gfMultiply(locator[i] || 0, syndromes[k - i])
    if (delta === 0) {
      shift++
      continue
    }
    const scale = gfMultiply(delta, gfInverse(last))
    const next = locator.slice()
    for (let i = 0; i < previous.length; i++) {
      next[i + shift] = (next[i + shift] || 0) ^ gfMultiply(scale, previous[i])
    }
    if (2 * errors <= k) {
      previous = locator
      errors = k + 1 - errors
      last = delta
      shift = 1
    } else {
      shift++
    }
    locator = next
  }
  if (2 * errors > eccLength) return null
  // Chien search: the codeword at index i has the locator a^(n-1-i), an error where the
  // locator polynomial is 0 at its inverse
  const evalPoly = (poly, x) => {
    let sum = 0
    for (let i = poly.length - 1; i >= 0; i--) sum = gfMultiply(sum, x) ^ (poly[i] || 0)
    return sum
  }
  const at = []
  for (let i = 0; i < n; i++) {
    if (evalPoly(locator, gfInverse(gfPow(2, n - 1 - i))) === 0) at.push(i)
  }
  if (at.length !== errors) return null
  // Forney: each error's value, from the evaluator (syndromes x locator, mod x^n) over the
  // locator's formal derivative (its odd powers), times the locator a^(n-1-i) itself
  const evaluator = new Array(eccLength).fill(0)
  for (let i = 0; i < eccLength; i++) {
    for (let j = 0; j <= i && j < locator.length; j++) {
      evaluator[i] ^= gfMultiply(syndromes[i - j], locator[j] || 0)
    }
  }
  const derivative = locator.map((c, i) => (i % 2 === 1 ? c : 0)).slice(1)
  const out = codewords.slice()
  for (const i of at) {
    const x = gfPow(2, n - 1 - i)
    const inverse = gfInverse(x)
    const denominator = evalPoly(derivative, inverse)
    if (denominator === 0) return null
    out[i] ^= gfMultiply(x, gfMultiply(evalPoly(evaluator, inverse), gfInverse(denominator)))
  }
  const check = (x) => out.reduce((sum, c) => gfMultiply(sum, x) ^ c, 0)
  for (let i = 0; i < eccLength; i++) if (check(gfPow(2, i)) !== 0) return null
  return { codewords: out, count: at.length }
}

function gfPow(x, power) {
  let result = 1
  for (let i = 0; i < power; i++) result = gfMultiply(result, x)
  return result
}

// x^254 is x's inverse in GF(256)
function gfInverse(x) {
  if (x === 0) throw new Error('no inverse of 0')
  return gfPow(x, 254)
}

function gfMultiply(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

module.exports = { readQr, decode }
