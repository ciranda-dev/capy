// Code in messages, as Slack, Telegram and Discord write it: inline code between single backticks and blocks between triple ones, the language named after the opening fence. A message stays its plain text (sealed, signed, searched and read by the AI as typed, and an older app shows the backticks); this is how the window reads it. Pure, no imports: test/code-renderer.js runs it, and workers/lib/code.js reads the same ranges for the worker.
//
// A run of backticks opens and the next run of exactly as many closes, so a longer fence holds a shorter one. Three or more make a block, which may span lines; one or two make inline code, which may not (a stray backtick never swallows the rest of a message). Inline code that starts and ends with a space loses one at each end; only spaces is no code. A block's first line is its language when it is one word or nothing, and one line break before the closing fence isn't part of it; a block with nothing in it is no block. A fence that never closes runs to the end of the message, as CommonMark's does, when it opens its line, names a language or nothing and has code on the lines after it. Anything else that doesn't close stays text, as typed.
//
// The rest is for the composer, which reads its draft line by line: a line that starts with a fence opens a block, a line that is that fence alone closes it, and a block that isn't closed runs to the end of the draft (draftLines). Each edit is { from, to, text, start, end }: the text that replaces value.slice(from, to), and the selection after it.

export const LANG = /^[A-Za-z0-9_+#.-]{1,32}$/
const TICK = 96 // `

// The runs of backticks in a text: { start, size, next }, `next` the index of the next run of the
// same size (or -1), so that pairing them is one pass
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
  body = body.replace(/\n[ \t]*$/, '') // the line the closing fence is on
  if (body === '' && lang) {
    body = lang // "```return\n```": the word is the code
    lang = ''
  }
  if (body.trim() === '') return null
  return { type: 'block', text: body, lang }
}

// Whether the character at `at` starts its line, or has only spaces and tabs before it there
function opensLine(text, at) {
  for (let i = at - 1; i >= 0; i--) {
    const char = text[i]
    if (char === '\n') return true
    if (char !== ' ' && char !== '\t') return false
  }
  return true
}

// A fence that never closes: a block to the end of the text when it opens its line, the rest of
// that line is a language or nothing, and the lines after it hold code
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

// A text as its parts, in order: { type: 'text' | 'code' | 'block', start, end, text, lang }
// (`lang` on a block only, '' when it names none). start and end are where the part is in the
// text, fences included; `text` is what it shows
export function codeParts(text) {
  if (typeof text !== 'string' || text === '') return []
  const parts = []
  const runs = text.includes('`') ? runsOf(text) : []
  const spent = new Set() // runs that closed a pair with nothing in it: they open nothing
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

// Where a text's code is: [[start, end]], fences included
export function codeRanges(text) {
  return codeParts(text)
    .filter((part) => part.type !== 'text')
    .map((part) => [part.start, part.end])
}

// Whether [start, end) touches any of the ranges
export function inCode(ranges, start, end) {
  return ranges.some(([from, to]) => start < to && from < end)
}

// A text where nothing is drawn (a notification, a search hit): code as what it says, without
// its backticks or its language; `map` changes the rest (Capy's names, say)
export function plainText(text, map = (same) => same) {
  return codeParts(text)
    .map((part) => (part.type === 'text' ? map(part.text) : part.text))
    .join('')
}

// A text on one line, as a quote, the pinned bar and the room list show it: its parts with a
// block as its first line, so that code can be drawn as code there too (the rest of the line's
// rules, one line and an ellipsis, are the place's own)
export function lineParts(text) {
  return codeParts(text).map((part) =>
    part.type === 'block' ? { ...part, text: part.text.split('\n')[0] } : part
  )
}

// The blocks of a text, in order: what "Copy code" copies
export function blocksOf(text) {
  return codeParts(text).filter((part) => part.type === 'block')
}

const OPENS = /^[ \t]*(`{3,})[^`]*$/ // a fence at the start of a line, then a language or nothing
const CLOSES = /^[ \t]*(`{3,})[ \t]*$/ // a fence alone on its line

// The draft line by line, as the composer draws it: { kind, start, end, size, last }, kind one of
// 'text', 'open' (the fence that opens a block), 'code' or 'close' (the fence alone that closes
// it, as long as the one that opened it). start and end are where the line is, its line break
// left out; `size` is its block's fence, `last` marks the last line of a block left open (it runs
// to the end of the draft)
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

// Whether the draft holds a block, closed or not: the composer is in code then
export function hasBlock(value) {
  return draftLines(value).some((line) => line.kind === 'open')
}

// The draft's blocks: { start, end, size, closed, open, close }, from the start of the opening
// fence's line to the end of the closing one's (or of the draft)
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

// The block the caret is in, its fence lines included, or null
export function blockAt(value, caret) {
  if (typeof value !== 'string' || !Number.isInteger(caret)) return null
  return blocksIn(value).find((block) => caret >= block.start && caret <= block.end) || null
}

// Whether the caret is in code of any kind (no mention list opens there)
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

// The selection [start, end) in code: one line inline, several lines (or `block`) a block on
// lines of its own, which with `lines` takes the selected lines whole. Fences longer than any run
// of backticks in it, so it shows as it is. With nothing selected, an empty pair with the caret
// in it. The selection after it is the code; `after` is where its closing fence ends, and `block`
// says it made a block
export function wrapCode(value, start, end, { block = false, lines = false } = {}) {
  let from = Math.min(start, end)
  let to = Math.max(start, end)
  while (to > from && value[to - 1] === '\n') to-- // a selection's last line break stays out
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

// Inline code taken out again: the selection is what is between its backticks, or is the code
// with its backticks. Null when it isn't inline code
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

// A block taken out again: the selected lines are its code, between its fences, or are the
// block with its fences. Null when they aren't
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

// An empty block the caret is in, taken away with its line break: Code block twice with nothing
// selected leaves the draft as it was. Null when the caret isn't in one
function emptyBlockAt(value, caret) {
  const block = blockAt(value, caret)
  if (!block?.closed || value.slice(block.open.end, block.close.start).trim() !== '') return null
  const from = block.end < value.length ? block.start : Math.max(0, block.start - 1)
  const to = block.end < value.length ? block.end + 1 : block.end
  return { from, to, text: '', start: from, end: from }
}

// Code (⌘E) or Code block: the selection in code, or out of it again when it already is, so
// pressing it twice changes nothing. Several lines are always a block. Inside a block, where
// it would only add backticks to code, nothing (null)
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

// Tab in a block: a tab at the caret; a selection's lines each get one at their start. With
// `out` (Shift+Tab) each line loses one: its tab, or up to four spaces. A tab, never spaces:
// it reaches an older app and a copy as typed, and the block draws it four wide. Null when
// nothing changes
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
    // Shift+Tab with the caret on one line: the caret moves with its line, never before it
    const moved = Math.max(first, from - (lines[0].length - changed[0].length))
    return { from: first, to: stop, text, start: moved, end: moved }
  }
  return { from: first, to: stop, text, start: first, end: first + text.length }
}

// Enter in a block: a new line, indented as the caret's line is
export function newLine(value, start, end) {
  const from = Math.min(start, end)
  const to = Math.max(start, end)
  const indent = /^[ \t]*/.exec(value.slice(lineStartOf(value, from), from))[0]
  const text = '\n' + indent
  return { from, to, text, start: from + text.length, end: from + text.length }
}

// Esc in a block: out of it. A block left open is closed (its fence on a line of its own, or
// on its last line when that is empty) and the caret goes after it; in a closed one the caret
// goes past its closing fence, to the next line when there is one. `on` says the caret is
// still at the end of the fence's line, where the composer counts it as out. Null outside one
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

// Pasted text that looks like code: two lines or more, one of them indented, and no fence of its
// own (code already fenced goes as it is)
export function looksLikeCode(text) {
  if (typeof text !== 'string' || text.includes('```')) return false
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '')
  return lines.length >= 2 && lines.some((line) => /^[ \t]+\S/.test(line))
}
