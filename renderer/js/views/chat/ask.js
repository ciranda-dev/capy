// Search and ask, opened from the header's search button: every word typed is looked
// for at once in the room's transcripts, minutes and messages (the worker searches), results
// grouped by call with who said it and when; Ask (or Enter) puts the question to the LLM on
// this computer, which answers from the pieces of the meetings nearest it and cites them [1].
// A result or a citation opens that call's notes at that moment. The room's meetings are
// indexed on this computer (ai.js, workers/qvac.js) when the panel opens, and after this
// computer writes a call's minutes; the index stays here, for this identity only.
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as ai from '../../ai.js'
import {
  mountIndex,
  onIndexChange,
  spaceOf,
  indexOf,
  scheduleIndex,
  whenIndexed,
  termsError
} from '../../ask-index.js'
import { accepted, askTerms } from '../../model-terms.js'
import { t, liveWords } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { clock } from '../call/insights.js'
import { h, iconButton } from './dom.js'
import { nameOf } from './state.js'
import { jumpTo } from './messages.js'
// still loaded here, so every module loads in the order it did
import './tasks.js'
import { attempt, each, listOf, numberOf, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import { shortDay } from './task-meta.js'

const SEARCH_DELAY = 150 // ms after the last key before the worker searches
const INDEX_DELAY = 3000 // ms after the room's calls change before they're indexed again
// What a peer sent as a list of records: the objects in it
const records = (items) => listOf(items).filter((item) => item && typeof item === 'object')
const FIELDS = liveWords(() => ({
  title: t('Title'),
  summary: t('Summary'),
  topic: t('Topic'),
  decision: t('Decision'),
  task: t('Action item'),
  question: t('Open question'),
  step: t('Next step')
}))

let ui = null
let room = null
let shownFor = null // the room the panel is open for
let searchTimer = null
let results = null // the last search-results for the query on screen
let answer = null // { question, text, citations, state: 'thinking' | 'writing' | 'done' | 'failed', error }
let asking = null // { cancel } while an answer is coming
const afterMinutes = new Set() // rooms this computer just wrote minutes for
let download = null // the search model's first download: its percentage

export function mountAsk(element, { close }) {
  const title = h('h2', { class: 'members__title' }, t('Search & ask'))
  const closeButton = iconButton('x', t('Close search'))
  const input = h('input', {
    class: 'input__control ask__input',
    type: 'search',
    placeholder: t('Search, or ask about this room’s calls'),
    'aria-label': t('Search or ask')
  })
  const askButton = h(
    'button',
    { type: 'submit', class: 'btn btn--primary ask__go', disabled: true },
    icon('sparkle'),
    t('Ask')
  )
  // the standard's search field, a wrapper with the magnifier; Ask, the panel's primary
  const glass = icon('search')
  glass.classList.add('input__icon')
  const form = h(
    'form',
    { class: 'ask__form' },
    h('label', { class: 'input input--search ask__field' }, glass, input),
    askButton
  )
  // a question (and what is searched) is 1000 at most, said near it and past it
  const limit = h('span', { class: 'ask__limit' })
  const held = limitField(input, TEXT.ask, limit)
  const status = h('p', { class: 'ask__status', 'aria-live': 'polite' })
  const body = h('div', { class: 'ask__body' })
  element.replaceChildren(
    h(
      'div',
      { class: 'members__head' },
      title,
      h('span', { class: 'members__count' }),
      closeButton
    ),
    form,
    limit,
    status,
    body
  )
  closeButton.addEventListener('click', close)
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close()
  })
  input.addEventListener(
    'input',
    safely(() => {
      askButton.disabled = !input.value.trim() || !held.ok()
      clearTimeout(searchTimer)
      searchTimer = setTimeout(safely(search), SEARCH_DELAY)
    })
  )
  form.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      const question = input.value.trim()
      if (question && held.ok()) askQuestion(question)
    })
  )
  ui = { element, input, askButton, status, body, held }

  bus.on(
    'search-results',
    safely((message) => {
      if (!message || message.roomId !== room?.id || message.query !== input.value.trim()) return
      // each call with its hits, and the messages, as lists of records whatever came
      results = {
        ...message,
        calls: records(message.calls).map((call) => ({ ...call, hits: records(call.hits) })),
        messages: records(message.messages)
      }
      draw()
    })
  )
  mountIndex()
  onIndexChange(
    safely((roomId) => {
      if (room?.id === roomId) draw()
    })
  )
  // A call got minutes or more of its transcript: indexed again while the panel shows the
  // room, or once its minutes land when this computer wrote them
  bus.on(
    'calls',
    safely((message) => {
      const { roomId, calls } = message || {}
      if (afterMinutes.has(roomId) && listOf(calls).some((call) => call?.minutes)) {
        afterMinutes.delete(roomId)
        scheduleIndex(roomId, 0)
      } else if (shownFor === roomId) scheduleIndex(roomId, INDEX_DELAY)
    })
  )
  events.on(
    'minutes-written',
    safely((message) => afterMinutes.add(message?.roomId))
  )
  ai.onProgress(
    safely((message) => {
      const { kind, percentage } = message || {}
      if (kind !== 'embed') return
      download = numberOf(percentage, 0) < 100 ? numberOf(percentage, 0) : null
      draw()
    })
  )
}

export function showAsk(next) {
  try {
    room = next
    shownFor = room?.id ?? null
    if (!room) return
    scheduleIndex(room.id, 0)
    draw()
    ui.input.focus()
    ui.input.select()
  } catch (err) {
    report(err)
  }
}

export function hideAsk() {
  shownFor = null
}

export function renderAsk(next) {
  try {
    if (next !== room) {
      room = next
      results = null
      answer = null
      attempt(() => asking?.cancel())
      asking = null
      if (ui) ui.input.value = ''
      if (shownFor !== null && room) {
        shownFor = room.id
        scheduleIndex(room.id, 0)
      }
    }
    draw()
  } catch (err) {
    report(err)
  }
}

function search() {
  if (!room) return
  const query = ui.input.value.trim()
  if (!query || !ui.held.ok()) {
    results = null
    draw()
    return
  }
  bus.send('search', { roomId: room.id, query })
}

async function askQuestion(question) {
  if (!room) return
  asking?.cancel()
  const roomId = room.id
  // the model the answer reads the room with comes with Google's terms, accepted first
  if (!accepted('gemma')) {
    if (!(await askTerms('gemma'))) {
      answer = { question, text: '', citations: [], state: 'failed', error: termsError().message }
      draw()
      return
    }
    scheduleIndex(roomId, 0)
  }
  answer = { question, text: '', citations: [], state: 'thinking' }
  draw()
  const current = answer
  try {
    await whenIndexed(roomId) // the answer reads it
    const run = ai.askMeetings(spaceOf(roomId), question, {
      onDelta(text) {
        if (answer !== current) return
        current.text += text
        current.state = 'writing'
        draw()
      }
    })
    asking = run
    const final = await run.promise
    if (answer !== current) return
    current.text = textOf(final?.text, 20000)
    current.citations = records(final?.citations)
    current.state = 'done'
  } catch (err) {
    if (answer !== current) return
    current.state = 'failed'
    current.error = textOf(err?.message, 300)
  } finally {
    if (asking && answer === current) asking = null
  }
  draw()
}

// Each part (status, answer, results) is drawn alone: one that throws is reported and the rest
// stay
function draw() {
  if (!ui) return
  const index = room ? attempt(() => indexOf(room.id), null) : null
  ui.status.replaceChildren(...attempt(() => statusLine(index), []))
  const parts = []
  if (answer) {
    parts.push(attempt(() => answerCard(answer), brokenItem('section', 'ask-answer')))
  }
  const found = results && results.query === ui.input.value.trim()
  // Under an answer, a search that found nothing for the question says nothing
  const nothing = found && results.calls.length === 0 && results.messages.length === 0
  if (found && !(answer && nothing)) {
    parts.push(...attempt(() => resultsView(results), [brokenItem('div', 'ask-group')]))
  } else if (!answer) parts.push(attempt(() => hints(), brokenItem('div', 'ask__hints')))
  ui.body.replaceChildren(...parts)
}

function statusLine(index) {
  if (download !== null) {
    return [
      h('span', { class: 'ask__dot ask__dot--busy' }),
      t('Downloading the search model, once ({percent}%)', { percent: Math.round(download) })
    ]
  }
  if (!index) return []
  // nothing is read until the search model's terms are accepted on this computer
  if (index.state === 'terms') {
    const accept = h('button', { type: 'button', class: 'ask__terms' }, t('Read and accept'))
    accept.addEventListener(
      'click',
      safely(async () => {
        if ((await askTerms('gemma')) && room) scheduleIndex(room.id, 0)
      })
    )
    return [
      h('span', { class: 'ask__dot ask__dot--off' }),
      t('Asking about calls uses a model with terms of its own.') + ' ',
      accept
    ]
  }
  if (index.state === 'indexing') {
    return [
      h('span', { class: 'ask__dot ask__dot--busy' }),
      t('Reading the room’s calls on this computer…')
    ]
  }
  if (index.state === 'failed') {
    return [
      h('span', { class: 'ask__dot ask__dot--off' }),
      t('Asking is off: {error}', { error: t(textOf(index.error, 300)) })
    ]
  }
  return [
    h('span', { class: 'ask__dot' }),
    index.calls === 0
      ? t('No calls with notes yet: search covers the messages')
      : index.calls === 1
        ? t('1 call ready to ask about, on this computer')
        : t('{count} calls ready to ask about, on this computer', { count: index.calls })
  ]
}

function hints() {
  return h(
    'div',
    { class: 'ask__hints' },
    h('p', { class: 'ask__hint-title' }, t('Find anything said or decided here')),
    h(
      'p',
      { class: 'ask__hint' },
      t('Search the calls and messages, or press Ask for an answer written on this computer.')
    ),
    h(
      'div',
      { class: 'ask__examples' },
      ...[t('What did we decide?'), t('Who is doing what?'), t('What is still open?')].map(
        (example) => {
          const chip = h(
            'button',
            { type: 'button', class: 'chip chip--btn ask__example' },
            example
          )
          chip.addEventListener(
            'click',
            safely(() => {
              ui.input.value = example
              ui.askButton.disabled = false
              askQuestion(example)
            })
          )
          return chip
        }
      )
    )
  )
}

function answerCard(current) {
  const head = h(
    'div',
    { class: 'ask-answer__head' },
    icon('sparkle'),
    h('span', { class: 'ask-answer__label' }, t('Answer'))
  )
  const card = h('section', { class: 'ask-answer', 'aria-live': 'polite' }, head)
  if (current.state === 'thinking') {
    card.append(
      h('p', { class: 'ask-answer__text ask-answer__text--muted' }, t('Reading the calls…'))
    )
    return card
  }
  if (current.state === 'failed') {
    card.append(
      h(
        'p',
        { class: 'ask-answer__text ask-answer__text--muted' },
        t("Couldn't answer: {error}", { error: t(textOf(current.error, 300)) })
      )
    )
    return card
  }
  if (current.state === 'done' && !current.text) {
    card.append(
      h(
        'p',
        { class: 'ask-answer__text ask-answer__text--muted' },
        // no piece of what this computer indexed came close: a search's fact, not the calls'
        t(
          'Capy found nothing close to that in the calls this computer has. Try other words, or search for them above.'
        )
      )
    )
    return card
  }
  card.append(h('p', { class: 'ask-answer__text' }, ...withCitations(current)))
  if (current.state === 'done' && records(current.citations).length > 0) {
    const sources = h('ol', { class: 'ask-sources' })
    sources.append(...each(current.citations, sourceRow, () => brokenItem('li', 'ask-source')))
    card.append(h('p', { class: 'ask-sources__title' }, t('From')), sources)
  }
  if (current.state === 'done') {
    card.append(aiNotice('ask-answer__foot'))
  }
  return card
}

// The answer's text, its [n] as buttons to the moment it read; numbers it made up stay text
function withCitations(current) {
  const citations = records(current.citations)
  const byN = new Map(citations.map((citation) => [citation.n, citation]))
  const out = []
  const text = textOf(current.text, 20000).trim()
  let at = 0
  for (const match of text.matchAll(/\[(\d{1,2})\]/g)) {
    out.push(text.slice(at, match.index))
    const citation = byN.get(Number(match[1]))
    out.push(
      citation
        ? attempt(() => citationButton(citation), '')
        : current.state === 'done'
          ? ''
          : match[0]
    )
    at = match.index + match[0].length
  }
  out.push(text.slice(at))
  return out
}

function citationButton(citation) {
  const button = h(
    'button',
    { type: 'button', class: 'ask-cite mono', title: t('Open the notes at this moment') },
    textOf(citation.n, 10)
  )
  button.addEventListener(
    'click',
    safely(() => openAt(citation.callId, citation.kind, citation.startMs))
  )
  return button
}

function sourceRow(citation) {
  const day = shortDay(Number(textOf(citation.callId, 40).slice(0, 15)))
  const time = clock(numberOf(citation.startMs, 0))
  const where =
    citation.kind === 'minutes'
      ? t('Minutes')
      : citation.kind === 'decisions'
        ? t('Decisions at {time}', { time })
        : t('Transcript at {time}', { time })
  // The piece's own lines, past its "Call on …" header, without the minutes' bullets
  const quote = textOf(citation.text, 5000)
    .split('\n')
    .slice(1)
    .map((line) => line.replace(/^-\s+/, ''))
    .join(' · ')
    .slice(0, 180)
  const row = h(
    'li',
    {},
    h(
      'button',
      { type: 'button', class: 'ask-source' },
      h('span', { class: 'ask-cite mono' }, textOf(citation.n, 10)),
      h(
        'span',
        { class: 'ask-source__text' },
        h('span', { class: 'ask-source__where' }, t('Call, {day} · {where}', { day, where })),
        h('span', { class: 'ask-source__quote' }, quote + (quote.length === 180 ? '…' : ''))
      )
    )
  )
  row.firstChild.addEventListener(
    'click',
    safely(() => openAt(citation.callId, citation.kind, citation.startMs))
  )
  return row
}

function openAt(callId, kind, startMs, key, mark) {
  events.emit('open-notes', {
    roomId: room.id,
    callId,
    tab: kind === 'minutes' ? 'minutes' : 'transcript',
    at: kind === 'minutes' ? undefined : startMs,
    // a decision opens on its own mark among the lines; a cited piece of them, on the
    // moment of the first
    key: kind === 'minutes' || kind === 'decision' ? undefined : key,
    mark: kind === 'decision' ? mark : undefined
  })
}

function resultsView(found) {
  const count = found.calls.reduce((sum, call) => sum + call.hits.length, 0) + found.messages.length
  const parts = [
    h(
      'p',
      { class: 'ask__count' },
      count === 0
        ? t('No results for “{query}”', { query: found.query })
        : count === 1
          ? t('1 result')
          : t('{count} results', { count })
    )
  ]
  parts.push(
    ...each(
      found.calls,
      (call) => {
        const group = h(
          'section',
          { class: 'ask-group' },
          h(
            'h3',
            { class: 'ask-group__title' },
            icon('phone'),
            h('span', {}, textOf(call.title, 200) || t('Call')),
            h('span', { class: 'ask-group__when mono' }, shortDay(call.startedAt))
          )
        )
        group.append(
          ...each(
            call.hits,
            (hit) => hitRow(call, hit),
            () => brokenItem('div', 'ask-hit')
          )
        )
        return group
      },
      () => brokenItem('div', 'ask-group')
    )
  )
  if (found.messages.length > 0) {
    const group = h(
      'section',
      { class: 'ask-group' },
      h('h3', { class: 'ask-group__title' }, icon('message'), h('span', {}, t('Messages')))
    )
    group.append(
      ...each(
        found.messages,
        (message) => {
          const row = h(
            'button',
            { type: 'button', class: 'ask-hit' },
            h(
              'span',
              { class: 'ask-hit__who' },
              nameOf(room, message.from),
              h('span', { class: 'ask-hit__time mono' }, shortDay(message.at))
            ),
            h('span', { class: 'ask-hit__text' }, ...marked(message.text, message.ranges))
          )
          row.addEventListener(
            'click',
            safely(() => jumpTo(message.id))
          )
          return row
        },
        () => brokenItem('div', 'ask-hit')
      )
    )
    parts.push(group)
  }
  return parts
}

function hitRow(call, hit) {
  const who =
    hit.kind === 'minutes'
      ? h(
          'span',
          { class: 'ask-hit__who ask-hit__who--field' },
          (typeof hit.field === 'string' && FIELDS[hit.field]) || t('Minutes')
        )
      : hit.kind === 'decision'
        ? h(
            'span',
            { class: 'ask-hit__who ask-hit__who--field' },
            t('Decision'),
            h('span', { class: 'ask-hit__time mono' }, clock(numberOf(hit.startMs, 0)))
          )
        : h(
            'span',
            { class: 'ask-hit__who' },
            nameOf(room, hit.key),
            h('span', { class: 'ask-hit__time mono' }, clock(numberOf(hit.startMs, 0)))
          )
  const row = h(
    'button',
    { type: 'button', class: 'ask-hit' },
    who,
    h('span', { class: 'ask-hit__text' }, ...marked(hit.text, hit.ranges))
  )
  row.addEventListener(
    'click',
    safely(() =>
      openAt(
        call.callId,
        hit.kind === 'minutes' ? 'minutes' : hit.kind === 'decision' ? 'decision' : 'transcript',
        hit.startMs,
        hit.key,
        hit.id
      )
    )
  )
  return row
}

// A snippet with the words found in it marked: text nodes and <mark>, never HTML
function marked(value, ranges) {
  const text = textOf(value, 5000)
  const merged = []
  const valid = listOf(ranges).filter(
    (range) => Array.isArray(range) && Number.isFinite(range[0]) && Number.isFinite(range[1])
  )
  for (const [from, to] of valid.sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1]
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else merged.push([from, to])
  }
  const out = []
  let at = 0
  for (const [from, to] of merged) {
    if (from < at || to > text.length) continue
    out.push(text.slice(at, from), h('mark', { class: 'ask-mark' }, text.slice(from, to)))
    at = to
  }
  out.push(text.slice(at))
  return out
}
