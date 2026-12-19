// What a call's notes, the room's Tasks panel and its Decisions panel save as files: the notes as Markdown and as a PDF
// (the HTML main draws, electron/savepdf.js), the tasks as Markdown and CSV, the decisions as Markdown. Every file goes
// where the person picks in the system's save dialog, written by main (bridge.saveTextFile, bridge.savePdf): nothing is
// fetched or left in a temporary folder. A secure room has none of it. The views build a plain document of what they show
// and these functions only lay it out, so the Markdown and the PDF hold the same: an empty part is left out whole, and
// nothing is added that the notes don't hold (no logo, no "made with"). Peer text is escaped for each format: HTML in the
// PDF, a table's | and a tag's < in Markdown, a formula's first character in a CSV.
import { t, lang } from './i18n.js'
import { ICONS } from './ui/icons.js'

// ---- Words and dates

// A day as YYYY-MM-DD on this computer's clock (a spreadsheet reads it), or ''
export function isoDay(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const date = new Date(ms)
  const pad = (n) => String(n).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
}

// "3 Nov 2026", in the app's language
export function longDay(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  return new Date(ms).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })
}

// "6 Nov", in the app's language
export function shortDay(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  return new Date(ms).toLocaleDateString(lang, { day: 'numeric', month: 'short' })
}

// A title as a file's name: no folders, nothing a file system refuses, no direction marks (a
// right-to-left sentence wraps a name in isolates), at most 60 characters before the extension
const NOT_IN_NAMES = /[\\/:*?"<>|\u0000-\u001f\u007f؜‎‏‪-‮⁦-⁩]/g
export function fileName(title, fallback = t('Call')) {
  const name = String(title ?? '')
    .replace(NOT_IN_NAMES, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim()
  return name || fallback
}

// A file's whole name: its stem (in the app's language, around a title), then the extension
export function fileNameOf(stem, extension) {
  return fileName(stem, t('Call')) + '.' + extension
}

// ---- Markdown

// One line of someone's words: spaces and line breaks as one space, and a < that would open a tag
// (or an autolink) escaped, so a viewer that renders HTML shows it as text
export function mdLine(text) {
  return mdText(
    String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

// Someone's words over several lines (a summary), each kept
export function mdText(text) {
  return String(text ?? '').replace(/<(?=[A-Za-z/!?])/g, '\\<')
}

// A table's cell: one line, its | escaped
export function mdCell(text) {
  return mdLine(text).replace(/\|/g, '\\|')
}

function mdTable(head, rows) {
  const line = (cells) => '| ' + cells.map(mdCell).join(' | ') + ' |'
  return [line(head), '| ' + head.map(() => '---').join(' | ') + ' |', ...rows.map(line)]
}

// Lines joined with blank lines between the groups: [['# Title'], ['- a', '- b'], …]
function joinBlocks(blocks) {
  return (
    blocks
      .filter((lines) => lines && lines.length > 0)
      .map((lines) => lines.join('\n'))
      .join('\n\n') + '\n'
  )
}

// ---- CSV (RFC 4180, UTF-8 with a BOM, \r\n)

// A cell: one that starts as a formula would (=, +, -, @, a tab or a return) gets a ' first, so a
// spreadsheet never runs a peer's words; quoted when it holds a comma, a quote or a line break
export function csvField(value) {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text
}

export function csv(rows) {
  return '\uFEFF' + rows.map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n'
}

// ---- HTML (the PDF)

export function esc(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// A sentence of the app's with pieces of HTML in it: t() with stand-ins, escaped, then the pieces
function htmlT(key, pieces) {
  const marks = {}
  const vars = {}
  Object.keys(pieces).forEach((name, i) => {
    const mark = '\u0001' + i + '\u0002'
    marks[mark] = pieces[name]
    vars[name] = mark
  })
  let out = esc(t(key, vars))
  for (const [mark, html] of Object.entries(marks)) out = out.split(mark).join(html)
  return out
}

// A clock or a day: left to right in any sentence, in the mono face
const clockHtml = (text) => `<span class="clock" dir="ltr">${esc(text)}</span>`

// Someone's words (a title, a name, a line of the transcript): isolated, so their own direction
// sets their punctuation inside a right-to-left page, and a left-to-right one too
const peer = (text) => `<bdi>${esc(text)}</bdi>`

// The app's sparkle (ui/icons.js), the AI's mark, in the accent
function sparkle() {
  const d = /\sd="([^"]+)"/.exec(String(ICONS.sparkle || ''))?.[1] || ''
  return `<svg class="spark" viewBox="0 0 24 24" aria-hidden="true"><path d="${esc(d)}"/></svg>`
}

// ---- A call's notes
// What every part says, from the document the notes view built:
//   { eyebrow, title, when, date, people: [names], minutes: null | { by (null: yours), summary,
//     agenda: [{ title, covered, summary }], decisions: [text], actionItems: [{ task, owner,
//     due }], topics: [{ title, summary }], openQuestions: [text], nextSteps: [text], approved:
//     null | { names, digest } (who approved the room's minutes, and their digest) },
//     decisions: [{ text, by, at }], tasks: [{ title, owner, due, done }], shared: [{ kind, text,
//     done, owner }], polls: [{ question, kind, rows: [{ label, count, who: [names] | null }],
//     spread, read }], transcript: { items: [{ chapter } | { at, name, words, next }] } }
// Whose words the minutes are: never "Capy's", the model's on someone's computer
export function aiNote(by) {
  return by
    ? t(
        'Written by the AI on {name}’s computer, from the call’s transcript. Nobody checked these words: read them against the transcript below.',
        { name: by }
      )
    : t(
        'Written by the AI on your computer, from the call’s transcript. Nobody checked these words: read them against the transcript below.'
      )
}

const has = (list) => Array.isArray(list) && list.length > 0

// "Approved by Ana and Bruno", the names in the app's language
function approvedBy(approved) {
  let names = approved.names.join(', ')
  try {
    names = new Intl.ListFormat(lang === 'en' ? undefined : lang, {
      style: 'long',
      type: 'conjunction'
    }).format(approved.names)
  } catch {}
  return t('Approved by {names}', { names })
}

// Whether the minutes carry approvals to name (never "approved by nobody")
function approvals(minutes) {
  const approved = minutes?.approved
  return approved && has(approved.names) && /^[0-9a-f]{64}$/.test(String(approved.digest || ''))
    ? approved
    : null
}

function minutesShown(minutes) {
  if (!minutes) return false
  return (
    !!String(minutes.summary || '').trim() ||
    ['agenda', 'decisions', 'actionItems', 'topics', 'openQuestions', 'nextSteps'].some((key) =>
      has(minutes[key])
    )
  )
}

const chaptersOf = (doc) => (doc.transcript?.items || []).some((item) => item.chapter)

export function notesMarkdown(doc) {
  const blocks = [['# ' + mdLine(doc.title)], [mdLine(doc.eyebrow)], [mdLine(doc.when)]]
  if (has(doc.people)) {
    blocks.push(['**' + t('People') + ':** ' + doc.people.map(mdLine).join(', ')])
  }
  const m = doc.minutes
  if (minutesShown(m)) {
    const note = ['> ✦ ' + mdLine(aiNote(m.by))]
    // Who approved the room's minutes, and the digest their approvals name
    const approved = approvals(m)
    if (approved) {
      note.push(
        '>',
        '> ✓ ' + mdLine(approvedBy(approved)),
        '> ' +
          mdLine(t('Minutes digest (BLAKE2b-256 of the room’s minutes record)')) +
          ': `' +
          approved.digest +
          '`'
      )
    }
    blocks.push(['## ' + t('Minutes')], note)
    if (String(m.summary || '').trim()) blocks.push([mdText(String(m.summary).trim())])
    const sub = (title, list, line) => {
      if (has(list)) blocks.push(['### ' + title], list.map(line))
    }
    sub(
      t('Agenda'),
      m.agenda,
      (a) =>
        '- [' +
        (a.covered ? 'x' : ' ') +
        '] ' +
        mdLine(a.title) +
        (a.summary ? ': ' + mdLine(a.summary) : '')
    )
    sub(t('Decisions'), m.decisions, (text) => '- ' + mdLine(text))
    sub(
      t('Action items'),
      m.actionItems,
      (a) =>
        '- [ ] ' +
        mdLine(a.task) +
        (a.owner ? ' — ' + mdLine(a.owner) : '') +
        (a.due ? ' (' + mdLine(a.due) + ')' : '')
    )
    sub(
      t('Topics'),
      m.topics,
      (topic) => '- **' + mdLine(topic.title) + '**: ' + mdLine(topic.summary)
    )
    sub(t('Open questions'), m.openQuestions, (text) => '- ' + mdLine(text))
    sub(t('Next steps'), m.nextSteps, (text) => '- ' + mdLine(text))
  }
  if (has(doc.decisions)) {
    blocks.push(
      ['## ' + t('Decisions')],
      doc.decisions.map(
        (d) =>
          '- **' +
          mdLine(d.text) +
          '** — ' +
          mdLine(t('marked by {name} at {clock}', { name: d.by, clock: d.at }))
      )
    )
  }
  if (has(doc.tasks)) {
    blocks.push(
      ['## ' + t('Tasks')],
      mdTable(
        [t('Task'), t('Owner'), t('Due'), t('Done')],
        doc.tasks.map((task) => [
          task.title,
          task.owner || '—',
          task.due || '',
          task.done ? '✓' : ''
        ])
      )
    )
  }
  if (has(doc.shared)) {
    blocks.push(['## ' + t('Shared notes')])
    // a list's lines stay together; a heading or a paragraph stands on its own
    let list = null
    for (const block of doc.shared) {
      const text = mdLine(block.text)
      if (block.kind === 'bullet' || block.kind === 'check') {
        const line =
          block.kind === 'check'
            ? '- [' +
              (block.done ? 'x' : ' ') +
              '] ' +
              text +
              (block.owner ? ' (' + mdLine(block.owner) + ')' : '')
            : '- ' + text
        if (!list) blocks.push((list = []))
        list.push(line)
        continue
      }
      list = null
      if (!text) continue
      blocks.push([block.kind === 'heading' ? '### ' + text : text])
    }
  }
  if (has(doc.polls)) {
    blocks.push(['## ' + t('Polls')])
    for (const poll of doc.polls) {
      blocks.push(['**' + mdLine(poll.question) + '** · ' + poll.kind], [mdLine(pollRows(poll))])
      const more = [poll.spread, poll.read].filter(Boolean).map(mdLine)
      if (more.length) blocks.push([more.join(' · ')])
    }
  }
  const items = doc.transcript?.items || []
  if (items.length > 0) {
    blocks.push(['## ' + t('Transcript')])
    if (chaptersOf(doc)) blocks.push(['*✦ ' + t('Chapter titles by the AI on this computer') + '*'])
    for (const item of items) {
      blocks.push([
        item.chapter
          ? '### ✦ ' + mdLine(item.chapter)
          : '[' + item.at + '] ' + mdLine(item.name) + ': ' + mdLine(item.words)
      ])
    }
  }
  return joinBlocks(blocks)
}

// "Yes 3 (Ana, Bo) · No 1 (Dan)", who only where the Polls tab shows who
function pollRows(poll) {
  return (poll.rows || [])
    .map(
      (row) => row.label + ' ' + row.count + (has(row.who) ? ' (' + row.who.join(', ') + ')' : '')
    )
    .join(' · ')
}

// The page main prints: A4 or Letter, the light ink on white, Figtree, JetBrains Mono and, for
// Arabic, Noto Sans Arabic (main adds the fonts, electron/savepdf.js), every rule in logical
// properties so dir="rtl" mirrors it
const STYLE = `
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; background: #fff; color: #1a1030; font: 10.5pt/1.45 'Figtree', 'Noto Sans Arabic', -apple-system, 'Segoe UI', system-ui, sans-serif; overflow-wrap: anywhere; }
.clock, .mono { font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace; font-weight: 500; font-size: 0.92em; unicode-bidi: isolate; }
.head { padding-block-end: 10pt; border-block-end: 0.5pt solid #d9d2ee; }
.eyebrow { font: 500 8.5pt 'JetBrains Mono', ui-monospace, Menlo, 'Noto Sans Arabic', monospace; letter-spacing: 0.12em; text-transform: uppercase; color: #7c4ddb; }
.title { margin: 4pt 0 0; font-size: 22pt; font-weight: 800; line-height: 1.15; letter-spacing: -0.01em; }
.when { margin: 4pt 0 0; font-size: 10.5pt; color: #5b5572; }
[dir='rtl'] .eyebrow, [dir='rtl'] .title { letter-spacing: 0; font-family: 'Noto Sans Arabic', 'Figtree', sans-serif; }
h2 { margin: 14pt 0 6pt; font-size: 13pt; font-weight: 700; break-after: avoid; }
h3 { margin: 10pt 0 4pt; font-size: 11pt; font-weight: 700; break-after: avoid; }
p { margin: 0 0 4pt; }
ul { margin: 0; padding-inline-start: 14pt; }
li { margin: 2pt 0; }
ul.plain { list-style: none; padding-inline-start: 0; }
.people { margin: 10pt 0 0; }
.ai { margin: 6pt 0 0; padding-block: 8pt; padding-inline: 12pt 10pt; background: #f4f0fb; border-inline-start: 2pt solid #c7a6ff; border-start-end-radius: 6pt; border-end-end-radius: 6pt; }
.ai__mark { display: flex; gap: 6pt; align-items: flex-start; font-size: 9.5pt; line-height: 1.4; color: #5b5572; break-inside: avoid; break-after: avoid; }
.spark { width: 11pt; height: 11pt; flex: none; margin-block-start: 1pt; fill: none; stroke: #7c4ddb; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.ai > p { margin: 6pt 0 0; white-space: pre-line; }
.ai h3 { margin-block-start: 8pt; }
.by { color: #5b5572; }
.ai__approved { margin: 6pt 0 0; break-inside: avoid; }
.ai__approved-by { display: flex; gap: 5pt; margin: 0; font-size: 9.5pt; font-weight: 600; color: #1a6b46; }
.ai__digest { margin: 2pt 0 0; font-size: 8pt; color: #5b5572; overflow-wrap: anywhere; }
.ai__digest .mono { font-size: 7.5pt; }
table { width: 100%; margin-block-start: 2pt; border-collapse: collapse; font-size: 10pt; }
th { padding-block: 4pt; padding-inline: 0 6pt; border-block-end: 0.5pt solid #d9d2ee; text-align: start; font-size: 8.5pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #5b5572; }
[dir='rtl'] th { letter-spacing: 0; }
tr { break-inside: avoid; }
td { padding-block: 5pt; padding-inline: 0 6pt; border-block-end: 0.5pt solid #d9d2ee; vertical-align: top; }
td.c { white-space: nowrap; }
.poll { margin: 0 0 8pt; break-inside: avoid; }
.poll .kind, .poll .more { color: #5b5572; }
.chapters-note { margin: 0 0 4pt; font-size: 9pt; color: #5b5572; }
.chapter { display: flex; align-items: center; gap: 5pt; }
.chapter .spark { width: 10pt; height: 10pt; margin: 0; }
.turn { margin-block-start: 2pt; break-inside: avoid; }
.turn.is-new { margin-block-start: 6pt; }
.turn .at { margin-inline-end: 6pt; font-size: 9pt; color: #5b5572; }
.ai ul.plain li, ul.plain li { margin: 2pt 0; }
.turn .who { margin-inline-end: 4pt; font-size: 10pt; font-weight: 700; }
`

export function notesHtml(doc, { rtl = false, language = lang } = {}) {
  const out = []
  const comma = rtl ? '، ' : ', '
  out.push(
    '<header class="head">',
    `<div class="eyebrow">${peer(doc.eyebrow)}</div>`,
    `<h1 class="title">${peer(doc.title)}</h1>`,
    `<p class="when">${esc(doc.when)}</p>`,
    '</header>'
  )
  if (has(doc.people)) {
    const people = doc.people.map(peer).join(comma)
    out.push(`<p class="people"><b>${esc(t('People'))}:</b> ${people}</p>`)
  }
  const m = doc.minutes
  if (minutesShown(m)) {
    out.push(`<h2>${esc(t('Minutes'))}</h2>`, '<section class="ai">')
    out.push(`<div class="ai__mark">${sparkle()}<span>${esc(aiNote(m.by))}</span></div>`)
    const approved = approvals(m)
    if (approved) {
      out.push(
        '<div class="ai__approved">' +
          `<p class="ai__approved-by"><span class="tick" aria-hidden="true">✓</span>${esc(approvedBy(approved))}</p>` +
          `<p class="ai__digest">${esc(t('Minutes digest'))} · <span class="mono" dir="ltr">${esc(approved.digest)}</span></p>` +
          '</div>'
      )
    }
    if (String(m.summary || '').trim()) out.push(`<p>${peer(String(m.summary).trim())}</p>`)
    const sub = (title, list, item, plain = false) => {
      if (!has(list)) return
      out.push(
        `<h3>${esc(title)}</h3><ul${plain ? ' class="plain"' : ''}>`,
        ...list.map((entry) => `<li>${item(entry)}</li>`),
        '</ul>'
      )
    }
    // the agenda's own boxes are its marks
    const agendaItem = (a) =>
      (a.covered ? '☑ ' : '☐ ') + peer(a.title + (a.summary ? ': ' + a.summary : ''))
    sub(t('Agenda'), m.agenda, agendaItem, true)
    sub(t('Decisions'), m.decisions, peer)
    sub(t('Action items'), m.actionItems, (a) =>
      peer(a.task + (a.owner ? ' — ' + a.owner : '') + (a.due ? ' (' + a.due + ')' : ''))
    )
    sub(t('Topics'), m.topics, (topic) => `<b>${peer(topic.title)}</b>: ${peer(topic.summary)}`)
    sub(t('Open questions'), m.openQuestions, peer)
    sub(t('Next steps'), m.nextSteps, peer)
    out.push('</section>')
  }
  if (has(doc.decisions)) {
    out.push(`<h2>${esc(t('Decisions'))}</h2>`, '<ul class="plain">')
    for (const d of doc.decisions) {
      const by = htmlT('marked by {name} at {clock}', { name: peer(d.by), clock: clockHtml(d.at) })
      out.push(`<li><b>${peer(d.text)}</b> <span class="by">— ${by}</span></li>`)
    }
    out.push('</ul>')
  }
  if (has(doc.tasks)) {
    const head = [t('Task'), t('Owner'), t('Due'), t('Done')].map((word) => `<th>${esc(word)}</th>`)
    out.push(
      `<h2>${esc(t('Tasks'))}</h2>`,
      `<table><thead><tr>${head.join('')}</tr></thead><tbody>`
    )
    for (const task of doc.tasks) {
      out.push(
        '<tr>' +
          `<td>${peer(task.title)}</td>` +
          `<td class="c">${task.owner ? peer(task.owner) : '—'}</td>` +
          `<td class="c">${peer(task.due || '')}</td>` +
          `<td class="c">${task.done ? '✓' : ''}</td>` +
          '</tr>'
      )
    }
    out.push('</tbody></table>')
  }
  if (has(doc.shared)) {
    out.push(`<h2>${esc(t('Shared notes'))}</h2>`)
    let open = false
    const close = () => {
      if (open) out.push('</ul>')
      open = false
    }
    for (const block of doc.shared) {
      if (block.kind === 'bullet' || block.kind === 'check') {
        if (!open) out.push(block.kind === 'check' ? '<ul class="plain">' : '<ul>')
        open = true
        const owner = block.kind === 'check' && block.owner ? ' (' + block.owner + ')' : ''
        const box = block.kind === 'check' ? (block.done ? '☑ ' : '☐ ') : ''
        out.push(`<li>${box}${peer(block.text + owner)}</li>`)
        continue
      }
      close()
      if (!String(block.text || '').trim()) continue
      out.push(
        block.kind === 'heading' ? `<h3>${peer(block.text)}</h3>` : `<p>${peer(block.text)}</p>`
      )
    }
    close()
  }
  if (has(doc.polls)) {
    out.push(`<h2>${esc(t('Polls'))}</h2>`)
    for (const poll of doc.polls) {
      const rows = (poll.rows || []).map(
        (row) =>
          peer(row.label) +
          ' ' +
          esc(row.count) +
          (has(row.who) ? ' (' + row.who.map(peer).join(comma) + ')' : '')
      )
      const more = [poll.spread, poll.read].filter(Boolean).map(esc).join(' · ')
      out.push(
        '<p class="poll">' +
          `<b>${peer(poll.question)}</b> <span class="kind">· ${esc(poll.kind)}</span><br>` +
          rows.join(' · ') +
          (more ? `<br><span class="more">${more}</span>` : '') +
          '</p>'
      )
    }
  }
  const items = doc.transcript?.items || []
  if (items.length > 0) {
    out.push(`<h2>${esc(t('Transcript'))}</h2>`)
    if (chaptersOf(doc)) {
      out.push(
        `<p class="chapters-note">${esc(t('Chapter titles by the AI on this computer'))}</p>`
      )
    }
    for (const item of items) {
      if (item.chapter) {
        out.push(`<h3 class="chapter">${sparkle()}${peer(item.chapter)}</h3>`)
        continue
      }
      out.push(
        `<div class="turn${item.next ? ' is-new' : ''}">` +
          `<span class="at clock" dir="ltr">[${esc(item.at)}]</span>` +
          `<span class="who">${peer(item.name)}:</span>` +
          peer(item.words) +
          '</div>'
      )
    }
  }
  return (
    '<!doctype html>' +
    `<html lang="${esc(language)}" dir="${rtl ? 'rtl' : 'ltr'}">` +
    `<head><title>${esc(doc.title)}</title><style>${STYLE}</style></head>` +
    `<body>${out.join('\n')}</body></html>`
  )
}

// Every page's foot: the title and the call's day, and "Page 2 of 7", its two numbers left as
// {n} and {total} for main to give Chromium's (electron/savepdf.js)
export function notesFooter(doc) {
  return {
    left: [doc.title, doc.date].filter(Boolean).join(' · '),
    page: t('Page {n} of {total}')
  }
}

// ---- The Tasks panel

// rows: [{ title, owner ('' for nobody), dueAt, due (words when there is no day), done, overdue,
// from: { kind: 'room' } | { kind: 'meeting', title, day } | { kind: 'call', day } |
// { kind: 'checkin', day } }], open ones first, as the worker sorts them
function fromWords(from) {
  const day = shortDay(from?.day)
  if (from?.kind === 'meeting') return t('from {meeting} ({day})', { meeting: from.title, day })
  if (from?.kind === 'call') return t('from the call on {day}', { day })
  if (from?.kind === 'checkin') return t('from the check-in of {day}', { day })
  return t('from the room')
}

function dueWords(row) {
  return row.dueAt ? shortDay(row.dueAt) : row.due || ''
}

function taskLine(row) {
  const parts = [row.owner ? mdLine(row.owner) : t('unassigned')]
  const due = dueWords(row)
  if (due) {
    parts.push(t('due {day}', { day: mdLine(due) }) + (row.overdue ? ' ' + t('(overdue)') : ''))
  }
  parts.push(mdLine(fromWords(row.from)))
  return '- [' + (row.done ? 'x' : ' ') + '] ' + mdLine(row.title) + ' — ' + parts.join(' · ')
}

export function tasksMarkdown({ room, at, rows }) {
  const open = rows.filter((row) => !row.done)
  const done = rows.filter((row) => row.done)
  const blocks = [
    ['# ' + mdLine(t('Tasks · {room}', { room }))],
    [longDay(at) + ' · ' + t('{open} open, {done} done', { open: open.length, done: done.length })]
  ]
  if (open.length) blocks.push(['## ' + t('Open|tasks')], open.map(taskLine))
  if (done.length) blocks.push(['## ' + t('Done|tasks')], done.map(taskLine))
  return joinBlocks(blocks)
}

// The columns the records have, each value as it is or empty, never guessed: a task keeps no day
// it was done on nor who first added it (each change is a record of its own, the newest kept), so
// there are no such columns
export function tasksCsv(rows) {
  const head = [t('Task'), t('Owner'), t('Due'), t('Done'), t('From|tasks'), t('Call on')]
  return csv([
    head,
    ...rows.map((row) => [
      row.title,
      row.owner,
      row.dueAt ? isoDay(row.dueAt) : row.due || '',
      row.done ? t('Yes') : t('No'),
      row.from?.kind === 'meeting'
        ? row.from.title
        : row.from?.kind === 'call'
          ? t('Call')
          : row.from?.kind === 'checkin'
            ? row.from.title || t('Check-in')
            : '',
      row.from && row.from.kind !== 'room' ? isoDay(row.from.day) : ''
    ])
  ])
}

// ---- The Decisions panel

// groups: [{ title (the meeting's, or '' for a call nobody scheduled), startedAt, decisions:
// [{ text, by, at }] }], the newest meeting first, as the worker groups them
export function decisionsMarkdown({ room, at, groups }) {
  const count = groups.reduce((sum, group) => sum + group.decisions.length, 0)
  const decisions = count === 1 ? t('1 decision') : t('{count} decisions', { count })
  const meetings =
    groups.length === 1 ? t('1 meeting') : t('{count} meetings', { count: groups.length })
  const blocks = [
    ['# ' + mdLine(t('Decisions · {room}', { room }))],
    [longDay(at) + ' · ' + t('{decisions} in {meetings}', { decisions, meetings })]
  ]
  for (const group of groups) {
    blocks.push([
      '## ' +
        (group.title
          ? mdLine(group.title) + ' · ' + longDay(group.startedAt)
          : mdLine(t('Call on {day}', { day: longDay(group.startedAt) })))
    ])
    blocks.push(
      group.decisions.map(
        (d) =>
          '- **' +
          mdLine(d.text) +
          '** — ' +
          mdLine(t('{name} at {clock}', { name: d.by, clock: d.at }))
      )
    )
  }
  return joinBlocks(blocks)
}

// ---- Saving

// A text file through the system's save dialog (main writes it, 0600): 'saved' or 'cancelled';
// it throws when it couldn't be written
export async function saveText(name, text) {
  const save = window.bridge?.saveTextFile
  if (typeof save !== 'function') throw new Error('Saving needs the app')
  return (await save({ name, text })) ? 'saved' : 'cancelled'
}
