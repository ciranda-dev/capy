export const LANG = /^[A-Za-z0-9_+#.-]{1,32}$/
const TICK = 96

function runsOf(text) {
  const runs = []
  for (let i = 0; i < text.length;) {
    if (text.charCodeAt(i) !== TICK) {
      i++
      continue
    }
    let j = i + 1
    while (j < text.length && text.charCodeAt(j) === TICK) j++
    runs.push({ start: i, size: j - i, next: -1 })
    i = j
  }
  const after = new Map()
  for (let k = runs.length - 1; k >= 0; k--) {
    const next = after.get(runs[k].size)
    if (next !== undefined) runs[k].next = next
    after.set(runs[k].size, k)
  }
  return runs
}

function inlineOf(inner) {
  if (inner.includes('\n') || inner.trim() === '') return null
  const padded = inner[0] === ' ' && inner[inner.length - 1] === ' '
  return { type: 'code', text: padded ? inner.slice(1, -1) : inner }
}

function blockOf(inner) {
  let lang = ''
  let body = inner
  const nl = inner.indexOf('\n')
  if (nl !== -1) {
    const first = inner.slice(0, nl).trim()
    if (first === '' || LANG.test(first)) {
      lang = first
      body = inner.slice(nl + 1)
    }
  }
  body = body.replace(/\n[ \t]*$/, '')
  if (body === '' && lang) {
    body = lang
    lang = ''
  }
  if (body.trim() === '') return null
  return { type: 'block', text: body, lang }
}

function opensLine(text, at) {
  for (let i = at - 1; i >= 0; i--) {
    const char = text[i]
    if (char === '\n') return true
    if (char !== ' ' && char !== '\t') return false
  }
  return true
}

function openBlockOf(text, run) {
  if (run.size < 3 || !opensLine(text, run.start)) return null
  const inner = text.slice(run.start + run.size)
  const nl = inner.indexOf('\n')
  if (nl === -1) return null
  const first = inner.slice(0, nl).trim()
  if ((first !== '' && !LANG.test(first)) || inner.slice(nl + 1).trim() === '') return null
  return blockOf(inner)
}

function textPart(text, start, end) {
  return { type: 'text', start, end, text: text.slice(start, end) }
}

export function codeParts(text) {
  if (typeof text !== 'string' || text === '') return []
  const parts = []
  const runs = text.includes('`') ? runsOf(text) : []
  const spent = new Set()
  let at = 0
  for (let k = 0; k < runs.length;) {
    const open = runs[k]
    if (open.next === -1) {
      const part = spent.has(k) ? null : openBlockOf(text, open)
      if (part) {
        if (open.start > at) parts.push(textPart(text, at, open.start))
        parts.push({ ...part, start: open.start, end: text.length })
        at = text.length
        break
      }
      k++
      continue
    }
    const close = runs[open.next]
    const inner = text.slice(open.start + open.size, close.start)
    const part = open.size >= 3 ? blockOf(inner) : inlineOf(inner)
    if (!part) {
      spent.add(open.next)
      k++
      continue
    }
    if (open.start > at) parts.push(textPart(text, at, open.start))
    const end = close.start + close.size
    parts.push({ ...part, start: open.start, end })
    at = end
    k = open.next + 1
  }
  if (at < text.length) parts.push(textPart(text, at, text.length))
  return parts
}

export function codeRanges(text) {
  return codeParts(text)
    .filter((part) => part.type !== 'text')
    .map((part) => [part.start, part.end])
}

export function inCode(ranges, start, end) {
  return ranges.some(([from, to]) => start < to && from < end)
}

export function plainText(text, map = (same) => same) {
  return codeParts(text)
    .map((part) => (part.type === 'text' ? map(part.text) : part.text))
    .join('')
}

export function lineParts(text) {
  return codeParts(text).map((part) =>
    part.type === 'block' ? { ...part, text: part.text.split('\n')[0] } : part
  )
}

export function blocksOf(text) {
  return codeParts(text).filter((part) => part.type === 'block')
}

const OPENS = /^[ \t]*(`{3,})[^`]*$/
const CLOSES = /^[ \t]*(`{3,})[ \t]*$/

export function draftLines(value) {
  const text = typeof value === 'string' ? value : ''
  const lines = []
  let size = 0
  let at = 0
  for (const line of text.split('\n')) {
    const entry = { kind: 'text', start: at, end: at + line.length, size: 0, last: false }
    if (!size) {
      const fence = OPENS.exec(line)
      if (fence) {
        size = fence[1].length
        entry.kind = 'open'
      }
    } else {
      const fence = CLOSES.exec(line)
      entry.kind = fence && fence[1].length === size ? 'close' : 'code'
    }
    entry.size = size
    if (entry.kind === 'close') size = 0
    lines.push(entry)
    at += line.length + 1
  }
  if (size) lines[lines.length - 1].last = true
  return lines
}

export function hasBlock(value) {
  return draftLines(value).some((line) => line.kind === 'open')
}

function blocksIn(value) {
  const blocks = []
  let current = null
  for (const line of draftLines(value)) {
    if (line.kind === 'open') {
      current = { start: line.start, end: value.length, size: line.size, closed: false, open: line }
      blocks.push(current)
    } else if (line.kind === 'close') {
      current.end = line.end
      current.closed = true
      current.close = line
      current = null
    }
  }
  return blocks
}

export function blockAt(value, caret) {
  if (typeof value !== 'string' || !Number.isInteger(caret)) return null
  return blocksIn(value).find((block) => caret >= block.start && caret <= block.end) || null
}

export function inCodeAt(value, caret) {
  if (blockAt(value, caret)) return true
  return codeParts(value).some(
    (part) => part.type !== 'text' && part.start < caret && caret < part.end
  )
}

function sizesOf(text) {
  return new Set(runsOf(text).map((run) => run.size))
}

function lineStartOf(value, at) {
  return value.lastIndexOf('\n', at - 1) + 1
}

function lineEndOf(value, at) {
  const stop = value.indexOf('\n', at)
  return stop === -1 ? value.length : stop
}

export function wrapCode(value, start, end, { block = false, lines = false } = {}) {
  let from = Math.min(start, end)
  let to = Math.max(start, end)
  while (to > from && value[to - 1] === '\n') to--
  let selected = value.slice(from, to)
  const sizes = sizesOf(selected)
  const size = !sizes.has(1) ? 1 : !sizes.has(2) ? 2 : 0
  if (!block && size && !selected.includes('\n')) {
    const fence = '`'.repeat(size)
    const pad =
      selected !== '' &&
      (selected[0] === '`' ||
        selected[selected.length - 1] === '`' ||
        (selected[0] === ' ' && selected[selected.length - 1] === ' '))
        ? ' '
        : ''
    const text = fence + pad + selected + pad + fence
    const inner = from + size + pad.length
    return { from, to, text, start: inner, end: inner + selected.length, after: from + text.length }
  }
  if (lines && from < to) {
    from = lineStartOf(value, from)
    to = lineEndOf(value, to)
    selected = value.slice(from, to)
  }
  const fence = '`'.repeat(Math.max(3, ...[...sizesOf(selected)].map((n) => n + 1)))
  const before = from > 0 && value[from - 1] !== '\n' ? '\n' : ''
  const after = to < value.length && value[to] !== '\n' ? '\n' : ''
  const text = before + fence + '\n' + selected + '\n' + fence + after
  const inner = from + before.length + fence.length + 1
  return {
    from,
    to,
    text,
    start: inner,
    end: inner + selected.length,
    after: from + text.length - after.length,
    block: true
  }
}

function unwrapInline(value, from, to) {
  for (const pad of [0, 1]) {
    if (pad && (value[from - 1] !== ' ' || value[to] !== ' ')) continue
    let before = 0
    while (from - pad - before > 0 && value[from - pad - before - 1] === '`') before++
    let after = 0
    while (to + pad + after < value.length && value[to + pad + after] === '`') after++
    if (before !== after || before < 1 || before > 2) continue
    const start = from - pad - before
    const end = to + pad + after
    const part = codeParts(value.slice(start, end))
    if (part.length !== 1 || part[0].type !== 'code') continue
    const inner = value.slice(from, to)
    return { from: start, to: end, text: inner, start, end: start + inner.length }
  }
  const parts = codeParts(value.slice(from, to))
  if (parts.length === 1 && parts[0].type === 'code' && !value.slice(from, to).includes('\n')) {
    const text = parts[0].text
    return { from, to, text, start: from, end: from + text.length }
  }
  return null
}

function unwrapBlock(value, from, to) {
  const lines = draftLines(value)
  const last = to > from && value[to - 1] === '\n' ? to - 1 : to
  const first = lines.findIndex((line) => from >= line.start && from <= line.end)
  const end = lines.findIndex((line) => last >= line.start && last <= line.end)
  if (first === -1 || end === -1) return null
  const fenced = (a, b) =>
    lines[a]?.kind === 'open' &&
    lines[b]?.kind === 'close' &&
    lines.slice(a + 1, b).every((line) => line.kind === 'code')
  let a = -1
  let b = -1
  if (fenced(first - 1, end + 1)) {
    a = first - 1
    b = end + 1
  } else if (end > first && fenced(first, end)) {
    a = first
    b = end
  } else return null
  const text = b - a > 1 ? value.slice(lines[a + 1].start, lines[b - 1].end) : ''
  const start = lines[a].start
  return { from: start, to: lines[b].end, text, start, end: start + text.length }
}

function emptyBlockAt(value, caret) {
  const block = blockAt(value, caret)
  if (!block?.closed || value.slice(block.open.end, block.close.start).trim() !== '') return null
  const from = block.end < value.length ? block.start : Math.max(0, block.start - 1)
  const to = block.end < value.length ? block.end + 1 : block.end
  return { from, to, text: '', start: from, end: from }
}

export function toggleCode(value, start, end, { block = false } = {}) {
  const from = Math.min(start, end)
  const to = Math.max(start, end)
  const lines = /\n/.test(value.slice(from, to).replace(/\n+$/, ''))
  if (block || lines) {
    const out = from < to ? unwrapBlock(value, from, to) : emptyBlockAt(value, from)
    if (out) return out
  } else {
    const out = from < to ? unwrapInline(value, from, to) : null
    if (out) return out
  }
  if (blockAt(value, from) || blockAt(value, to)) return null
  return wrapCode(value, from, to, { block: block || lines, lines: true })
}

// a tab, never spaces: it reaches an older app and a copy as typed
export function indentLines(value, start, end, { out = false, unit = '\t' } = {}) {
  const from = Math.min(start, end)
  const to = Math.max(start, end)
  if (!out && from === to) {
    return { from, to, text: unit, start: from + unit.length, end: from + unit.length }
  }
  const first = lineStartOf(value, from)
  const last = to > from && value[to - 1] === '\n' ? to - 1 : to
  const stop = lineEndOf(value, last)
  const lines = value.slice(first, stop).split('\n')
  const width = unit === '\t' ? 4 : unit.length
  const changed = lines.map((line) => {
    if (!out) return line === '' ? line : unit + line
    if (line.startsWith('\t')) return line.slice(1)
    return line.slice(Math.min(width, /^ */.exec(line)[0].length))
  })
  const text = changed.join('\n')
  if (text === lines.join('\n')) return null
  if (from === to) {
    const moved = Math.max(first, from - (lines[0].length - changed[0].length))
    return { from: first, to: stop, text, start: moved, end: moved }
  }
  return { from: first, to: stop, text, start: first, end: first + text.length }
}

export function newLine(value, start, end) {
  const from = Math.min(start, end)
  const to = Math.max(start, end)
  const indent = /^[ \t]*/.exec(value.slice(lineStartOf(value, from), from))[0]
  const text = '\n' + indent
  return { from, to, text, start: from + text.length, end: from + text.length }
}

export function leaveBlock(value, caret) {
  const block = blockAt(value, caret)
  if (!block) return null
  if (block.closed) {
    const at = block.end < value.length ? block.end + 1 : block.end
    return { from: at, to: at, text: '', start: at, end: at, on: at === block.end }
  }
  const fence = '`'.repeat(block.size)
  const start = lineStartOf(value, value.length)
  const blank = start > block.open.end && value.slice(start).trim() === ''
  const from = blank ? start : value.length
  const text = (blank ? '' : '\n') + fence
  const at = from + text.length
  return { from, to: value.length, text, start: at, end: at, on: true }
}

export function looksLikeCode(text) {
  if (typeof text !== 'string' || text.includes('```')) return false
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '')
  return lines.length >= 2 && lines.some((line) => /^[ \t]+\S/.test(line))
}
