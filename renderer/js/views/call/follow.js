// The AI that follows a call, on this computer with QVAC (js/ai.js):
//
// - "Catch me up": a card over the stage for whoever joins a call that has been going a while,
//   with a few sentences on what they missed, the decisions and what is still open. It writes
//   itself when the model is on this computer and not too big for its memory, waits for a click
//   when it is, and says so plainly, with a way to Settings, when there is no model.
// - "So far": a view next to the transcript, with the topics, the decisions and the open
//   questions up to now, written again every few minutes while it is on screen.
//
// Both are the model's words, drawn as text under a mark that says so; they are never a line of
// the transcript and never someone's. Nothing here runs in a secure room, and nothing runs
// unless the person is looking at it or has the card: the LLM does one job at a time off the
// call's path (workers/qvac.js), behind the minutes and Ask.
import * as ai from '../../ai.js'
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import { icon } from '../../ui/icons.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { t, clockLocale } from '../../i18n.js'
import { report, attempt, safely, each, listOf, numberOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { catchUpPlan, livePlan, transcriptOf, totalWords, CATCHUP_MIN_MS } from './follow-plan.js'

const SETTLE = 2500 // ms the transcript gets to arrive whole before the card starts
const WINDOW = 25000 // ms after joining the missed transcript has to show up in
const WINDOW_LATE = 40000 // …and longer more, when nothing of it has come yet
const WATCH_EVERY = 5000 // ms between looks at whether the "so far" is due
const LIVE_RETRY = 3 * 60 * 1000 // ms before a "so far" that failed is tried again

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

// The Catch me up card's line before it writes: why it asks first, by what QVAC measured
// right now ('beside' the transcription, or the 'free' memory) or by the rule of thumb ('half')
export function offerText(weight) {
  if (weight === 'beside') {
    return t(
      'Right now this model may not fit beside the transcription, so it may be slow, or not load. A lighter one is in Settings → Notes & AI.'
    )
  }
  if (weight === 'free') {
    return t(
      'Right now this model may not fit in this computer’s free memory, so it may be slow, or not load. A lighter one is in Settings → Notes & AI.'
    )
  }
  if (weight === 'half') {
    return t(
      'This model needs more than half of this computer’s memory, so it may be slow. A lighter one is in Settings → Notes & AI.'
    )
  }
  return t('A short summary of what you missed, written on this computer.')
}

// The note under "So far" when the model in use may be too heavy for the call, as offerText
export function updatesText(weight) {
  if (weight === 'beside') {
    return t(
      'Right now this model may not fit beside the transcription, so updates may be slow, or not come. A lighter one is in Settings → Notes & AI.'
    )
  }
  if (weight === 'free') {
    return t(
      'Right now this model may not fit in this computer’s free memory, so updates may be slow, or not come. A lighter one is in Settings → Notes & AI.'
    )
  }
  return t(
    'This model needs more than half of this computer’s memory, so updates may be slow. A lighter one is in Settings → Notes & AI.'
  )
}

// who(key) → { name, tag }; names() → the people in the call; segments() → the call's transcript
// so far; secure() → whether this is a secure room; onChange() → the panel's content changed;
// callId() → the call's id (a catch-up starts from what was read of it ahead, read-ahead.js)
export function createFollow({ who, names, segments, secure, onChange, callId = () => null }) {
  const element = el('div', 'follow')
  element.hidden = true
  let card = null // the catch-up: { phase, joinedMs, fromMs, minutes, job, result, model, error }
  let view = 'transcript' // the transcript tab's view: 'transcript', 'sofar' or 'found'
  const sofar = {
    phase: 'idle', // idle, writing, done, error, no-model
    result: null,
    model: '',
    at: null,
    words: 0,
    runMs: 0,
    job: null,
    error: '',
    errorAt: 0,
    visible: false,
    timer: null,
    startedAt: 0,
    counts: null // { done, total } of a long call's parts, while it writes
  }

  const nameOf = (key) => {
    const person = attempt(() => who(key), null) || {}
    return textOf(person.name, 80) || '#' + textOf(person.tag, 16)
  }

  // What a model wrote, as plain text lists: the model reads peers' words, so what it wrote is
  // treated as data too (a list that isn't one is empty, a line that isn't text is left out)
  const linesOf = (value) =>
    listOf(value)
      .map((line) => textOf(line, 500))
      .filter(Boolean)
  const catchUpOf = (result) => ({
    summary: textOf(result?.summary, 2000),
    decisions: linesOf(result?.decisions),
    openQuestions: linesOf(result?.openQuestions)
  })
  const summaryOf = (result) => ({
    topics: listOf(result?.topics)
      .filter((topic) => topic && typeof topic === 'object')
      .map((topic) => ({ title: textOf(topic.title, 200), summary: textOf(topic.summary, 1000) })),
    decisions: linesOf(result?.decisions),
    openQuestions: linesOf(result?.openQuestions)
  })

  // Joined `joinedMs` into a call (ms on its own clock); `fromMs`, when this person was in it
  // before and left. Nothing in a secure room, nor with the switch off, nor a call this young
  function begin({ joinedMs, fromMs = 0 }) {
    reset()
    if (secure() || settings.get('catchUp') === false) return false
    if (!Number.isFinite(joinedMs) || joinedMs - fromMs < CATCHUP_MIN_MS) return false
    const mine = { phase: 'waiting', joinedMs, fromMs, settle: null, timer: null }
    card = mine
    const give = (ms, last) => {
      mine.timer = setTimeout(
        safely(() => {
          if (card !== mine || mine.phase !== 'waiting') return
          // Nothing of the transcript has come: it is slow to replicate, so it gets longer
          if (!last && listOf(segments()).length === 0) return give(WINDOW_LATE - WINDOW, true)
          check(true)
        }),
        ms
      )
    }
    give(WINDOW, false)
    return true
  }

  // The transcript changed: a card waiting for what was missed looks again
  function transcriptChanged() {
    if (card?.phase === 'waiting') attempt(() => check(false))
  }

  function check(last) {
    const plan = catchUpPlan({ segments: segments(), joinedMs: card.joinedMs, fromMs: card.fromMs })
    if (plan.worth) {
      if (!card.settle) card.settle = setTimeout(safely(decide), SETTLE)
    } else if (last && !card.settle) {
      card = null
    }
  }

  async function decide() {
    const mine = card
    if (mine?.phase !== 'waiting') return
    const plan = catchUpPlan({ segments: segments(), joinedMs: mine.joinedMs, fromMs: mine.fromMs })
    if (!plan.worth) {
      card = null
      return
    }
    mine.minutes = Math.max(1, Math.round(numberOf(plan.ms) / 60000))
    mine.phase = 'checking'
    let here = false
    try {
      here = await ai.ready('llm')
    } catch (err) {
      // The AI worker didn't answer: the card says so, with Try again
      report(err)
      if (card !== mine) return
      mine.phase = 'error'
      mine.error = textOf(err?.message, 300)
      return draw()
    }
    if (card !== mine) return
    if (!here) mine.phase = 'no-model'
    else if (weight()) mine.phase = 'offer'
    else return write()
    draw()
  }

  // Whether the model in use may be too heavy for this call (ai.inCallWeight): 'beside' or 'free'
  // by QVAC's own fitter, 'half' by the rule of thumb where QVAC can't say; null: it runs
  function weight() {
    return attempt(() => {
      ai.keepFitsFresh()
      return ai.inCallWeight()
    }, null)
  }

  function write() {
    const mine = card
    if (!mine) return
    mine.phase = 'writing'
    const span = { fromMs: mine.fromMs, upToMs: mine.joinedMs }
    let job = null
    try {
      job = ai.catchUp(transcriptOf(segments(), nameOf, span), names(), {
        callId: attempt(callId, null)
      })
    } catch (err) {
      report(err)
      mine.phase = 'error'
      mine.error = textOf(err?.message, 300)
      return draw()
    }
    mine.job = job
    job.promise
      .then(
        safely((answer) => {
          if (card !== mine || mine.job !== job) return
          mine.phase = 'done'
          mine.result = catchUpOf(answer?.catchUp)
          mine.model = textOf(answer?.model, 80)
          // the worker's measure of the time to its first token, for the call's
          // diagnostics (workers/lib/calllog.js catchup=)
          const ttftMs = answer?.ttftMs
          if (Number.isInteger(ttftMs) && ttftMs >= 0) {
            bus.send('call-ai', { catchUp: { ttftMs, primed: answer.primed === true } })
          }
          draw()
        })
      )
      .catch((err) => {
        if (card !== mine || mine.job !== job) return
        // Cancelled: the minutes or Ask took the model first. A click writes it again. A job
        // the AI left hanging rejects too ('The AI stopped answering.'): Try again
        if (!err?.noModel && !err?.cancelled) report(err)
        mine.phase = err?.noModel ? 'no-model' : err?.cancelled ? 'offer' : 'error'
        mine.error = textOf(err?.message, 300)
        attempt(draw)
      })
    draw()
  }

  function dismiss() {
    attempt(() => card?.job?.cancel())
    clearTimeout(card?.settle)
    clearTimeout(card?.timer)
    card = null
    draw()
  }

  function draw() {
    if (!card || !PHASES.has(card.phase)) {
      element.hidden = true
      element.replaceChildren()
      return
    }
    try {
      const view = cardView()
      element.hidden = false
      element.replaceChildren(view)
    } catch (err) {
      // The card is only a help: when it can't be drawn it goes, its job with it
      report(err)
      attempt(() => card?.job?.cancel())
      clearTimeout(card?.settle)
      clearTimeout(card?.timer)
      card = null
      element.hidden = true
      element.replaceChildren()
    }
  }

  const PHASES = new Set(['writing', 'offer', 'no-model', 'error', 'done'])

  function cardView() {
    const box = el('section', 'follow-card')
    box.setAttribute('aria-label', t('Catch me up'))
    box.dataset.phase = card.phase
    const head = el('header', 'follow-card__head')
    const mark = el('span', 'follow-card__mark')
    mark.append(icon('sparkle'))
    const close = el('button', 'btn btn--sm btn--icon btn--quiet follow-card__close')
    close.type = 'button'
    close.setAttribute('aria-label', t('Dismiss'))
    close.title = t('Dismiss') + ' · Esc' // the topmost thing on the stage goes first
    close.append(icon('x'))
    close.addEventListener('click', safely(dismiss))
    head.append(
      mark,
      el('h2', 'follow-card__title', t('Catch me up')),
      el(
        'span',
        'follow-card__meta mono',
        t('{count} min missed', { count: numberOf(card.minutes) })
      ),
      close
    )
    box.append(head)

    // the card's foot (.actions): the way out first, the one primary last
    const actions = el('div', 'actions follow-card__actions')
    const button = (label, className, run) => {
      const b = el('button', 'btn ' + className, label)
      b.type = 'button'
      b.addEventListener('click', safely(run))
      return b
    }
    if (card.phase === 'writing') {
      box.setAttribute('aria-busy', 'true')
      box.append(
        el(
          'p',
          'follow-card__text',
          t('Writing a short summary of what you missed, on this computer…')
        )
      )
      const bar = el('span', 'follow-card__bar')
      bar.append(el('i', 'follow-card__fill'))
      box.append(bar)
    } else if (card.phase === 'no-model') {
      box.append(
        el(
          'p',
          'follow-card__text',
          t('Catch me up needs a model. Download one in Settings → Notes & AI.')
        )
      )
      actions.append(
        button(t('Not now'), 'btn--quiet', dismiss),
        button(t('Open Settings'), 'btn--primary', () => {
          events.emit('open-settings', { tab: 'notes' })
        })
      )
    } else if (card.phase === 'offer') {
      box.append(el('p', 'follow-card__text', offerText(weight())))
      actions.append(
        button(t('Not now'), 'btn--quiet', dismiss),
        button(t('Catch me up'), 'btn--primary', write)
      )
    } else if (card.phase === 'error') {
      box.append(
        el('p', 'follow-card__text', t("Couldn't catch you up: {error}", { error: t(card.error) }))
      )
      actions.append(
        button(t('Dismiss'), 'btn--quiet', dismiss),
        button(t('Try again'), 'btn--primary', write)
      )
    } else {
      box.setAttribute('aria-live', 'polite')
      box.append(...resultView(card.result))
      box.append(aiNotice('follow-card__foot'))
      actions.append(button(t('Dismiss'), 'btn--quiet', dismiss))
    }
    if (actions.children.length > 0) box.append(actions)
    return box
  }

  // What a model wrote for a catch-up: its summary, decisions and open questions, as text (never
  // markup)
  function resultView(result) {
    const out = []
    if (result?.summary) out.push(el('p', 'follow-card__text', textOf(result.summary, 2000)))
    out.push(list(t('Decided'), result?.decisions, 'check', t('Nothing was decided yet.')))
    out.push(list(t('Still open'), result?.openQuestions, 'info', t('No open questions.')))
    return out
  }

  function list(title, items, iconName, none) {
    const box = el('section', 'follow-list')
    box.append(el('h3', 'follow-list__title', title))
    const shown = listOf(items)
    if (shown.length === 0) {
      box.append(el('p', 'follow-list__none', none))
      return box
    }
    const ul = el('ul', 'follow-list__items')
    ul.append(
      ...each(
        shown,
        (text) => {
          const li = el('li', 'follow-list__item')
          li.append(icon(iconName), el('span', 'follow-list__text', textOf(text, 500)))
          return li
        },
        () => brokenItem('li', 'follow-list__item')
      )
    )
    box.append(ul)
    return box
  }

  // The switch at the top of the transcript tab: the transcript, the "so far", or what the AI
  // found; `lit` puts a dot on Found while a suggestion waits there
  function modeSwitch(onPick, { lit = false } = {}) {
    // a choice of three with one on (.seg)
    const group = el('div', 'seg follow-mode')
    group.setAttribute('role', 'radiogroup')
    group.setAttribute('aria-label', t('Transcript view'))
    for (const [id, label] of [
      ['transcript', t('Transcript')],
      ['sofar', t('So far')],
      ['found', t('Found')]
    ]) {
      const button = el(
        'button',
        'seg__item follow-mode__btn' + (id === 'found' && lit ? ' has-dot' : ''),
        label
      )
      button.type = 'button'
      button.dataset.view = id
      button.setAttribute('role', 'radio')
      button.setAttribute('aria-checked', String(view === id))
      button.addEventListener(
        'click',
        safely(() => {
          if (view === id) return
          view = id
          onPick()
        })
      )
      group.append(button)
    }
    return group
  }

  // Whether the "so far" is on screen: only then is it written, and again every few minutes
  function setVisible(on) {
    if (on === sofar.visible) return
    sofar.visible = on
    clearInterval(sofar.timer)
    sofar.timer = null
    if (on) {
      sofar.timer = setInterval(
        safely(() => tick()),
        WATCH_EVERY
      )
      safely(tick)()
    } else if (sofar.job) {
      attempt(() => sofar.job.cancel()) // nobody is looking: it is stale
      sofar.job = null
      sofar.phase = sofar.result ? 'done' : 'idle'
    }
  }

  async function tick(manual = false) {
    if (!sofar.visible || sofar.job || secure()) return
    if (sofar.phase === 'no-model' && ai.noModel('llm')) return // until one is downloaded
    if (sofar.phase === 'error' && Date.now() - sofar.errorAt < LIVE_RETRY && !manual) return
    // the refresh nobody asked for waits while the call struggles; the next tick tries
    if (!manual && ai.strained()) return
    const words = attempt(() => totalWords(segments()), 0)
    const plan = livePlan({
      now: Date.now(),
      lastAt: sofar.at,
      lastRunMs: sofar.runMs,
      words,
      lastWords: sofar.words,
      manual
    })
    if (!plan.due) return
    sofar.phase = 'writing' // holds the place while the model is looked for
    sofar.job = { cancel() {} }
    attempt(onChange)
    let here = false
    try {
      here = await ai.ready('llm')
    } catch (err) {
      // The AI worker didn't answer: an error to try again from, not a "writing" for ever
      report(err)
      sofar.job = null
      sofar.phase = 'error'
      sofar.error = textOf(err?.message, 300)
      sofar.errorAt = Date.now()
      return attempt(onChange)
    }
    if (!here) {
      sofar.job = null
      sofar.phase = 'no-model'
      attempt(onChange)
      return
    }
    if (!sofar.visible) {
      sofar.job = null
      sofar.phase = sofar.result ? 'done' : 'idle'
      return
    }
    start(words)
  }

  function start(words) {
    sofar.startedAt = Date.now()
    let job = null
    try {
      sofar.counts = null
      // a long call's parts done, as the worker counts them, and nothing claimed otherwise
      job = ai.liveSummary(transcriptOf(segments(), nameOf), names(), {
        onProgress: safely((percentage, counts) => {
          if (sofar.job !== job || !counts || counts.total < 2) return
          sofar.counts = counts
          attempt(onChange)
        })
      })
    } catch (err) {
      report(err)
      sofar.job = null
      sofar.phase = 'error'
      sofar.error = textOf(err?.message, 300)
      sofar.errorAt = Date.now()
      return attempt(onChange)
    }
    sofar.job = job
    job.promise
      .then(
        safely((answer) => {
          if (sofar.job !== job) return
          sofar.job = null
          sofar.result = summaryOf(answer?.summary)
          sofar.model = textOf(answer?.model, 80)
          sofar.at = Date.now()
          sofar.runMs = sofar.at - sofar.startedAt
          sofar.words = words
          sofar.phase = 'done'
          onChange()
        })
      )
      .catch((err) => {
        if (sofar.job !== job) return
        sofar.job = null
        if (err?.noModel) sofar.phase = 'no-model'
        else if (err?.cancelled) sofar.phase = sofar.result ? 'done' : 'idle'
        else {
          // (a job the AI left hanging rejects with 'The AI stopped answering.')
          report(err)
          sofar.phase = 'error'
          sofar.error = textOf(err?.message, 300)
          sofar.errorAt = Date.now()
        }
        attempt(onChange)
      })
  }

  function updateNow() {
    tick(true)
  }

  // The "so far" into the transcript tab's content, under `head`
  function renderSoFar(content, head) {
    try {
      drawSoFar(content, head)
    } catch (err) {
      report(err)
      content.replaceChildren(head, brokenItem('div', 'follow-sofar'))
    }
  }

  function drawSoFar(content, head) {
    const body = el('div', 'follow-sofar')
    const status = el('div', 'follow-sofar__status')
    const badge = el('span', 'follow-ai')
    badge.append(icon('sparkle'), document.createTextNode(t('AI summary')))
    const writing = sofar.phase === 'writing'
    const when = sofar.at
      ? t('Updated {time}', {
          time: new Date(sofar.at).toLocaleTimeString(clockLocale, {
            hour: '2-digit',
            minute: '2-digit'
          })
        })
      : ''
    const counts = writing ? sofar.counts : null
    status.append(
      badge,
      el(
        'span',
        'follow-sofar__when mono',
        counts
          ? t('Writing · {done} of {total} parts', counts)
          : writing
            ? t('Writing…')
            : when || t('Not written yet')
      )
    )
    body.append(status)

    if (sofar.phase === 'no-model') {
      body.append(
        el(
          'p',
          'follow-sofar__text',
          t('The summary needs a model. Download one in Settings → Notes & AI.')
        )
      )
      const open = el('button', 'btn btn--primary follow-sofar__settings', t('Open Settings'))
      open.type = 'button'
      open.addEventListener(
        'click',
        safely(() => events.emit('open-settings', { tab: 'notes' }))
      )
      body.append(open)
      content.replaceChildren(head, body)
      return
    }
    if (attempt(() => totalWords(segments()), 0) === 0) {
      body.append(
        el(
          'p',
          'follow-sofar__text',
          t('Nothing transcribed yet. The summary starts once there is something to sum up.')
        )
      )
      content.replaceChildren(head, body)
      return
    }
    if (sofar.phase === 'error') {
      body.append(
        el(
          'p',
          'follow-sofar__text',
          t("Couldn't write the summary: {error}", { error: t(sofar.error) })
        )
      )
    }
    const result = sofar.result || { topics: [], decisions: [], openQuestions: [] }
    const topics = el('section', 'follow-list')
    topics.append(el('h3', 'follow-list__title', t('Topics')))
    if (listOf(result.topics).length === 0) {
      topics.append(el('p', 'follow-list__none', writing ? t('Writing…') : t('None yet.')))
    } else {
      topics.append(
        ...each(
          result.topics,
          (topic) => {
            const item = el('div', 'follow-topic')
            item.append(el('strong', 'follow-topic__title', textOf(topic.title, 200)))
            const said = textOf(topic.summary, 1000)
            if (said) item.append(el('p', 'follow-topic__text', said))
            return item
          },
          () => brokenItem('div', 'follow-topic')
        )
      )
    }
    body.append(
      topics,
      list(t('Decisions'), result.decisions, 'check', t('None yet.')),
      list(t('Open questions'), result.openQuestions, 'info', t('None yet.'))
    )
    const foot = el('div', 'follow-sofar__foot')
    const again = el(
      'button',
      'btn follow-sofar__again',
      sofar.phase === 'error' ? t('Try again') : t('Update now')
    )
    again.type = 'button'
    again.disabled = writing
    again.addEventListener('click', safely(updateNow))
    foot.append(again)
    if (sofar.model) foot.append(aiNotice('follow-sofar__note'))
    const heavy = weight()
    if (heavy) foot.append(el('p', 'follow-sofar__note', updatesText(heavy)))
    body.append(foot)
    content.replaceChildren(head, body)
  }

  // A call ended, or this one was left: nothing runs or stays
  function reset() {
    if (card) {
      attempt(() => card.job?.cancel())
      clearTimeout(card.settle)
      clearTimeout(card.timer)
    }
    card = null
    draw()
    clearInterval(sofar.timer)
    sofar.timer = null
    attempt(() => sofar.job?.cancel())
    Object.assign(sofar, {
      phase: 'idle',
      result: null,
      model: '',
      at: null,
      words: 0,
      runMs: 0,
      job: null,
      error: '',
      errorAt: 0,
      visible: false,
      counts: null
    })
    view = 'transcript'
  }

  // Redraws the card when the model or the switch changed under it
  settings.onChange(
    'catchUp',
    safely(() => {
      if (settings.get('catchUp') === false && card) dismiss()
    })
  )

  return {
    element,
    begin: (joined) => attempt(() => begin(joined), false),
    transcriptChanged,
    reset: () => attempt(reset),
    // The card is over the stage: Esc dismisses it before anything else there
    shown: () => !element.hidden,
    dismiss: () => attempt(dismiss),
    mode: () => view,
    modeSwitch,
    setVisible: (on) => attempt(() => setVisible(on)),
    renderSoFar
  }
}
