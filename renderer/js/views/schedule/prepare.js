// "Prepare me": before a meeting, one card with the last time it was held (its minutes), the tasks still open, the
// decisions, and what happened in the room since, all from what this computer already has (the worker reads the room:
// `get-prepare`), and a short "Since last time" the LLM on this computer writes from those facts. Opening it is the
// click: it reads, it summarizes, and it writes nothing to the room. Without a model on this computer the card is the
// facts alone and says where to get one. The summary is marked as written by the AI here, and a fixed box holds it, so
// nothing moves when it arrives. Everything a peer wrote goes on screen as text (textContent), never as HTML.
import * as events from '../../events.js'
import * as ai from '../../ai.js'
import { request } from '../../request.js'
import { icon } from '../../ui/icons.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { h } from '../chat/dom.js'
import { Modal } from '../chat/modal.js'
import { t } from '../../i18n.js'
import { report, attempt, safely, each, listOf, numberOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { relative, roomName } from './state.js'

const SHOWN_TASKS = 6
const SHOWN_DECISIONS = 6
const SHOWN_MESSAGES = 5
const summaries = new Map() // 'room:meeting@date' -> { sig, summary, model }, so reopening isn't a rerun

// Whether this occurrence has a card: a meeting that is not called off, in an open room
export function canPrepare(item) {
  return !!item && !item.cancelled
}

// item: an occurrence of a meeting ({ roomId, meetingId, occurrence, title, start, … })
export function openPrepare(item) {
  try {
    open(item)
  } catch (err) {
    report(err)
  }
}

// The worker's facts of a room, as this card draws them: a peer wrote what is in them, so every
// field is checked here. `minutes` stays as it came: the model's side checks it again.
function cleanFacts(raw) {
  const facts = raw && typeof raw === 'object' ? raw : {}
  const last = facts.last && typeof facts.last === 'object' ? facts.last : null
  const objects = (list) => listOf(list).filter((one) => one && typeof one === 'object')
  return {
    title: textOf(facts.title, 200),
    taskCount: numberOf(facts.taskCount),
    messageCount: numberOf(facts.messageCount),
    last: last && {
      date: textOf(last.date, 12),
      startedAt: last.startedAt,
      people: numberOf(last.people),
      callId: textOf(last.callId, 80),
      minutes: last.minutes && typeof last.minutes === 'object' ? last.minutes : null,
      decisions: listOf(last.decisions)
        .map((text) => textOf(text, 300))
        .filter(Boolean)
    },
    tasks: objects(facts.tasks).map((task) => ({
      title: textOf(task.title, 300),
      owner: textOf(task.owner, 80),
      due: textOf(task.due, 40),
      mine: task.mine === true
    })),
    messages: objects(facts.messages).map((message) => ({
      name: textOf(message.name, 80),
      at: numberOf(message.at),
      text: textOf(message.text, 600)
    }))
  }
}

function open(item) {
  const ref = { roomId: item.roomId, meetingId: item.meetingId, occurrence: item.occurrence }
  const key = `${ref.roomId}:${ref.meetingId}@${ref.occurrence}`
  let closed = false
  const modal = new Modal({
    label: t('Prepare me'),
    onClose: () => {
      closed = true
    }
  })
  modal.dialog.classList.add('prepare')
  let facts = null // the worker's `prepare`, once it came
  let failure = ''
  let summary = { phase: 'waiting', text: '', model: '', error: '' }

  const close = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--quiet prepare__close',
      'aria-label': t('Close'),
      title: t('Close')
    },
    icon('x')
  )
  close.addEventListener(
    'click',
    safely(() => modal.close())
  )
  const head = h('header', { class: 'prepare__head' })
  const box = h('section', { class: 'prepare__summary', 'aria-live': 'polite' })
  const grid = h('div', { class: 'prepare__grid' })
  modal.open(close, head, box, grid)

  // Reads the room (the request gives up by itself when the room doesn't answer); the card then
  // says so, with Try again
  function load() {
    facts = null
    failure = ''
    summary = { phase: 'waiting', text: '', model: '', error: '' }
    paint()
    request('get-prepare', ref, 'prepare', (m) => m?.meetingId === ref.meetingId)
      .then((found) => {
        if (closed) return
        facts = cleanFacts(found)
        paint()
        summarize()
      })
      .catch((err) => {
        if (closed) return
        failure = textOf(err?.message, 300) || t('The room did not answer')
        paint()
      })
  }
  load()

  // The facts the model reads: the same the card shows, nothing else
  function factsForModel() {
    return {
      title: facts.title,
      last: facts.last && {
        date: facts.last.date,
        minutes: facts.last.minutes,
        decisions: facts.last.decisions
      },
      tasks: facts.tasks.map((task) => ({ title: task.title, owner: task.owner, due: task.due })),
      messages: facts.messages.map((message) => ({
        name: message.name,
        at: message.at,
        text: message.text
      }))
    }
  }

  async function summarize() {
    try {
      await summarizeFacts()
    } catch (err) {
      // Whatever went wrong, the summary box says so with Try again, not "Writing…" for ever
      report(err)
      summary = { phase: 'failed', text: '', model: '', error: textOf(err?.message, 300) }
      paint()
    }
  }

  async function summarizeFacts() {
    if (!facts.last && facts.tasks.length === 0 && facts.messages.length === 0) {
      summary = { phase: 'nothing', text: '', model: '', error: '' }
      return paint()
    }
    if (!(await ai.ready('llm'))) {
      summary = { phase: 'no-model', text: '', model: '', error: '' }
      return paint()
    }
    const sig = JSON.stringify(factsForModel())
    const kept = summaries.get(key)
    if (kept?.sig === sig) {
      summary = { phase: 'done', text: kept.summary, model: kept.model, error: '' }
      return paint()
    }
    summary = { phase: 'writing', text: '', model: '', error: '' }
    paint()
    try {
      const done = await ai.prepareSummary(factsForModel())
      const text = textOf(done?.summary, 4000)
      summaries.set(key, { sig, summary: text, model: textOf(done?.model, 80) })
      summary = { phase: 'done', text, model: textOf(done?.model, 80), error: '' }
    } catch (err) {
      // (the AI that stops answering rejects here: 'The AI stopped answering.')
      if (!err?.cancelled) report(err)
      summary = { phase: 'failed', text: '', model: '', error: textOf(err?.message, 300) }
    }
    if (!closed) paint()
  }

  // Each part of the card paints on its own: one that can't keeps what it had
  function paint() {
    if (closed) return
    attempt(() => {
      const when = item.start ? attempt(() => relative(item).toUpperCase(), '') : ''
      head.replaceChildren(
        h(
          'span',
          { class: 'prepare__eyebrow mono' },
          when ? t('PREPARE ME · {when}', { when }) : t('PREPARE ME')
        ),
        h('h2', { class: 'prepare__title' }, facts?.title || textOf(item.title, 200)),
        h('p', { class: 'prepare__sub' }, attempt(subtitle, ''))
      )
    })
    attempt(() => box.replaceChildren(...summaryView()))
    attempt(() => grid.replaceChildren(...(facts ? cards() : placeholders())))
  }

  function subtitle() {
    if (failure) return roomName(item.roomId)
    if (!facts) return t('Reading {room}…', { room: roomName(item.roomId) })
    if (!facts.last) return t('No earlier meeting of this one was held yet')
    const startedAt = new Date(facts.last.startedAt)
    if (!Number.isFinite(startedAt.getTime())) return roomName(item.roomId)
    const day = startedAt.toLocaleDateString(document.documentElement.lang || undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    })
    // people heard: their voice detectors wrote talking times (held with transcription off too)
    if (!facts.last.people) return t('Last held {day} · nobody was heard', { day })
    return facts.last.people === 1
      ? t('Last held {day} · 1 person spoke', { day })
      : t('Last held {day} · {count} people spoke', { day, count: facts.last.people })
  }

  function summaryView() {
    const top = h(
      'div',
      { class: 'prepare__summary-head' },
      h('span', { class: 'prepare__summary-title' }, t('Since last time')),
      h('span', { class: 'prepare__tag mono' }, t('AI · ON THIS COMPUTER'))
    )
    if (failure) {
      return [
        top,
        h(
          'p',
          { class: 'prepare__text is-muted' },
          t("Couldn't read the room: {error}", { error: failure })
        ),
        again(load)
      ]
    }
    const text = {
      waiting: () => t('Reading the room…'),
      writing: () => t('Writing it on this computer…'),
      nothing: () =>
        t('Nothing to catch up on yet: no earlier meeting, no open task, no new message.'),
      'no-model': () =>
        t('Download a model in Settings → Notes & AI to get a short summary. The facts are below.'),
      failed: () => t("Couldn't write the summary: {error}", { error: t(summary.error) }),
      done: () => summary.text
    }[summary.phase]()
    const out = [
      top,
      h('p', { class: 'prepare__text' + (summary.phase === 'done' ? '' : ' is-muted') }, text)
    ]
    if (summary.phase === 'failed') out.push(again(summarize))
    if (summary.phase === 'done') {
      out.push(aiNotice('prepare__foot'))
    }
    return out
  }

  // The button of a card that failed
  function again(run) {
    const button = h(
      'button',
      { type: 'button', class: 'btn btn--quiet prepare__again' },
      t('Try again')
    )
    button.addEventListener('click', safely(run))
    return button
  }

  function placeholders() {
    return ['LAST MINUTES', 'OPEN TASKS', 'DECISIONS', 'IN THE ROOM SINCE'].map(() =>
      h('section', { class: 'prepare__card is-waiting' })
    )
  }

  function cards() {
    // (a card whose records can't be drawn is a line saying so, not a hole in the grid)
    return [minutesCard, tasksCard, decisionsCard, messagesCard].map((make) =>
      attempt(make, brokenItem('section', 'prepare__card'))
    )
  }

  function card(label, ...children) {
    return h(
      'section',
      { class: 'prepare__card' },
      h('h3', { class: 'prepare__label mono' }, label),
      h('div', { class: 'prepare__card-body' }, ...children)
    )
  }

  function minutesCard() {
    const last = facts.last
    if (!last) return card(t('LAST MINUTES'), none(t('Nothing yet: this is the first one.')))
    if (!last.minutes) {
      const open = h(
        'button',
        { type: 'button', class: 'btn btn--sm btn--quiet prepare__open' },
        t('Open the notes')
      )
      open.addEventListener(
        'click',
        safely(() => {
          modal.close()
          events.emit('open-notes', { roomId: item.roomId, callId: last.callId, tab: 'transcript' })
        })
      )
      return card(t('LAST MINUTES'), none(t('The minutes of that meeting were not written.')), open)
    }
    const minutes = last.minutes
    const body = []
    if (minutes.title) body.push(h('p', { class: 'prepare__strong' }, textOf(minutes.title, 300)))
    if (minutes.summary) {
      body.push(h('p', { class: 'prepare__line' }, textOf(minutes.summary, 2000)))
    }
    const questions = listOf(minutes.openQuestions).slice(0, 3)
    if (questions.length > 0) {
      body.push(h('p', { class: 'prepare__sublabel' }, t('Open questions')))
      body.push(
        ...each(
          questions,
          (question) => h('p', { class: 'prepare__line' }, textOf(question, 500)),
          () => brokenItem('p', 'prepare__line')
        )
      )
    }
    return card(t('LAST MINUTES'), ...(body.length ? body : [none(t('The minutes are empty.'))]))
  }

  function tasksCard() {
    const label =
      facts.taskCount > 0 ? t('OPEN TASKS · {count}', { count: facts.taskCount }) : t('OPEN TASKS')
    if (facts.tasks.length === 0) return card(label, none(t('Nothing is open.')))
    const list = h('ul', { class: 'prepare__list' })
    list.append(
      ...each(
        facts.tasks.slice(0, SHOWN_TASKS),
        (task) => {
          const who = task.mine ? t('You') : task.owner
          const meta = [who, task.due].filter(Boolean).join(' · ')
          return h(
            'li',
            {},
            h('span', { class: 'prepare__line' }, task.title),
            meta ? h('span', { class: 'prepare__meta' }, meta) : null
          )
        },
        () => brokenItem('li')
      )
    )
    const more = facts.taskCount - Math.min(facts.tasks.length, SHOWN_TASKS)
    return card(
      label,
      list,
      more > 0
        ? h('p', { class: 'prepare__more mono' }, t('+ {count} more', { count: more }))
        : null
    )
  }

  function decisionsCard() {
    const seen = new Set()
    const all = []
    const add = (text) => {
      const line = textOf(text, 300).trim()
      const sig = line.toLowerCase()
      if (line && !seen.has(sig)) {
        seen.add(sig)
        all.push(line)
      }
    }
    for (const text of listOf(facts.last?.decisions)) add(text)
    for (const text of listOf(facts.last?.minutes?.decisions)) add(text)
    const label = all.length > 0 ? t('DECISIONS · {count}', { count: all.length }) : t('DECISIONS')
    if (all.length === 0) return card(label, none(t('None were recorded.')))
    const list = h('ul', { class: 'prepare__list' })
    for (const text of all.slice(0, SHOWN_DECISIONS)) {
      list.append(h('li', {}, h('span', { class: 'prepare__line' }, text)))
    }
    return card(label, list)
  }

  function messagesCard() {
    const label =
      facts.messageCount > 0
        ? t('IN THE ROOM SINCE · {count}', { count: facts.messageCount })
        : t('IN THE ROOM SINCE')
    if (facts.messages.length === 0) return card(label, none(t('No new messages.')))
    const list = h('ul', { class: 'prepare__list' })
    list.append(
      ...each(
        facts.messages.slice(-SHOWN_MESSAGES),
        (message) =>
          h(
            'li',
            {},
            h(
              'span',
              { class: 'prepare__line' },
              h('b', { class: 'prepare__who' }, message.name),
              ' ' + message.text
            )
          ),
        () => brokenItem('li')
      )
    )
    return card(label, list)
  }
}

function none(text) {
  return h('p', { class: 'prepare__none' }, text)
}
