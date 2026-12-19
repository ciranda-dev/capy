// Ask the past, during a call: the call panel's Ask tab. "What did we decide about the API last
// week?" is answered by the LLM on this computer from the room's earlier calls, their minutes,
// the decisions marked in them and their transcripts, the way the room's Search & ask
// (views/chat/ask.js) answers, citing the moments, and without leaving the call: a citation
// opens the piece it read right there under the answer, it does not take the window to the
// notes. The call you are in is left out ("the past"). It is the same index on this computer
// (ask-index.js) and the same models; nothing is sent anywhere, nothing is written to the room,
// and a secure room's call has no such tab (call.js). Everything a peer said or wrote goes in
// as text, never as markup.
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
import { icon } from '../../ui/icons.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { t } from '../../i18n.js'
import { clock } from './insights.js'
// still loaded here, so every module loads in the order it did
import '../chat/tasks.js'
import { report, attempt, safely, each, listOf, numberOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import { shortDay } from '../chat/task-meta.js'

const EXAMPLES = [
  () => t('What did we decide last time?'),
  () => t('What is still open?'),
  () => t('Who was going to do what?')
]

// The tab call.js registers (call/panel.js): { id, label, order, render, opened, reset }
export function askTab() {
  let view = null // { roomId, element, input, go, status, body }
  let state = null // { roomId, question, text, citations, phase, error, open }
  let asking = null // { cancel } while an answer comes
  let download = null // the search model's first download: its percentage
  let panelNow = null // what the panel last said it was: { roomId, callId }

  mountIndex()
  onIndexChange(
    safely((roomId) => {
      if (view && view.roomId === roomId) draw()
    })
  )
  ai.onProgress(
    safely((progress) => {
      if (progress?.kind !== 'embed') return
      const percentage = numberOf(progress.percentage, 100)
      download = percentage < 100 ? percentage : null
      if (view) draw()
    })
  )

  function build(roomId) {
    const element = el('section', 'call-ask')
    const head = el('header', 'call-ins__head')
    head.append(
      el('h2', 'call-ins__title', t('Ask the past')),
      el('span', 'call-ins__since', t('this room’s earlier calls, answered on this computer'))
    )
    const form = el('form', 'call-ask__form')
    const input = el('input', 'input call-ask__input')
    input.type = 'text'
    input.placeholder = t('What did we decide about…')
    input.setAttribute('aria-label', t('Ask about this room’s earlier calls'))
    const go = el('button', 'btn btn--primary btn--icon call-ask__go')
    go.type = 'submit'
    go.disabled = true
    go.setAttribute('aria-label', t('Ask'))
    go.title = t('Ask')
    go.append(icon('send'))
    form.append(input, go)
    // a question is 1000 at most, said near it and past it
    const limit = el('span', 'call-ask__limit')
    const held = limitField(input, TEXT.ask, limit)
    const status = el('p', 'call-ask__status')
    status.setAttribute('aria-live', 'polite')
    const body = el('div', 'call-ask__body')
    element.append(head, form, limit, status, body)

    input.addEventListener(
      'input',
      safely(() => sync())
    )
    input.addEventListener(
      'keydown',
      safely((event) => {
        if (event.key === 'Escape') input.blur()
      })
    )
    form.addEventListener(
      'submit',
      safely((event) => {
        event.preventDefault()
        const question = input.value.trim()
        if (question && !go.disabled) ask(question)
      })
    )
    return { roomId, element, input, go, status, body, held }
  }

  // The ask button follows the field and whether the LLM is here
  function sync() {
    if (!view) return
    const here = !ai.noModel('llm')
    view.input.disabled = !here
    view.go.disabled =
      !here || !view.input.value.trim() || state?.phase === 'thinking' || !view.held.ok()
  }

  async function ask(question) {
    if (!view || !panelNow) return
    asking?.cancel()
    const { roomId, callId } = panelNow
    // the search model's terms (Google's), accepted on this computer before it reads
    if (!accepted('gemma')) {
      const yes = await askTerms('gemma')
      if (!view || !panelNow) return
      if (!yes) {
        state = {
          roomId,
          question,
          text: '',
          citations: [],
          phase: 'failed',
          error: termsError().message,
          open: -1
        }
        draw()
        return
      }
      scheduleIndex(roomId, 0)
    }
    state = { roomId, question, text: '', citations: [], phase: 'thinking', error: '', open: -1 }
    const current = state
    draw()
    try {
      await whenIndexed(roomId) // the answer reads it
      const run = ai.askMeetings(spaceOf(roomId), question, {
        exclude: callId ? [callId] : [],
        today: new Date().toLocaleDateString('en-CA'),
        onDelta: safely((text) => {
          if (state !== current) return
          current.text = textOf(current.text + textOf(text, 20000), 20000)
          current.phase = 'writing'
          draw()
        })
      })
      asking = run
      const final = await run.promise
      if (state !== current) return
      current.text = textOf(final?.text, 20000)
      current.citations = citationsOf(final?.citations)
      current.phase = 'done'
    } catch (err) {
      if (state !== current) return
      // (an AI that stopped answering rejects here: the card says so, with Try again)
      if (!err?.cancelled) report(err)
      current.phase = 'failed'
      current.error = textOf(err?.message, 300)
    } finally {
      if (asking && state === current) asking = null
    }
    draw()
  }

  // What the model cited, as plain values: a citation of another shape is left out
  function citationsOf(citations) {
    return listOf(citations)
      .filter((citation) => citation && typeof citation === 'object')
      .map((citation) => ({
        n: numberOf(citation.n, -1),
        kind: textOf(citation.kind, 20),
        callId: textOf(citation.callId, 80),
        startMs: numberOf(citation.startMs),
        text: textOf(citation.text, 8000)
      }))
  }

  function draw() {
    if (!view) return
    attempt(sync)
    attempt(() => view.status.replaceChildren(...statusLine()))
    const answer = state && state.roomId === view.roomId ? state : null
    attempt(() => {
      view.body.replaceChildren(
        answer
          ? attempt(() => answerCard(answer), brokenItem('section', 'call-ask__answer'))
          : hints()
      )
    })
  }

  function statusLine() {
    if (ai.noModel('llm')) {
      return [dot('off'), t('Download a model in Settings → Notes & AI')]
    }
    if (download !== null) {
      return [
        dot('busy'),
        t('Downloading the search model, once ({percent}%)', {
          percent: Math.round(numberOf(download))
        })
      ]
    }
    const index = indexOf(view.roomId)
    // nothing is read until the search model's terms are accepted on this computer
    if (index?.state === 'terms') {
      const accept = el('button', 'call-ask__terms', t('Read and accept'))
      accept.type = 'button'
      const roomId = view.roomId
      accept.addEventListener(
        'click',
        safely(async () => {
          if (await askTerms('gemma')) scheduleIndex(roomId, 0)
        })
      )
      return [dot('off'), t('Asking about calls uses a model with terms of its own.') + ' ', accept]
    }
    if (!index || index.state === 'indexing') {
      return [dot('busy'), t('Reading the room’s calls on this computer…')]
    }
    if (index.state === 'failed') {
      return [dot('off'), t('Asking is off: {error}', { error: t(textOf(index.error, 300)) })]
    }
    return [dot(''), t('Ready: this call is left out')]
  }

  function hints() {
    const box = el('div', 'call-ask__hints')
    box.append(
      el(
        'p',
        'call-ask__hint',
        t('Ask about a decision, a task or anything said in this room’s earlier calls.')
      )
    )
    const chips = el('div', 'call-ask__examples')
    for (const example of EXAMPLES) {
      const label = example()
      const chip = el('button', 'chip chip--btn call-ask__example', label)
      chip.type = 'button'
      chip.addEventListener(
        'click',
        safely(() => {
          view.input.value = label
          ask(label)
        })
      )
      chips.append(chip)
    }
    box.append(chips)
    return box
  }

  function answerCard(current) {
    const card = el('section', 'call-ask__answer')
    card.setAttribute('aria-live', 'polite')
    const head = el('div', 'call-ask__answer-head')
    // (no model name beside it: the person needs the answer, not which model wrote it)
    head.append(el('span', 'call-ask__label mono', t('ANSWER')))
    card.append(head, el('p', 'call-ask__question', current.question))
    if (current.phase === 'thinking') {
      card.append(el('p', 'call-ask__text is-muted', t('Reading the calls…')))
      return card
    }
    if (current.phase === 'failed') {
      card.append(
        el(
          'p',
          'call-ask__text is-muted',
          t("Couldn't answer: {error}", { error: t(current.error) })
        )
      )
      const again = el('button', 'btn btn--quiet call-ask__again', t('Try again'))
      again.type = 'button'
      again.addEventListener(
        'click',
        safely(() => ask(current.question))
      )
      card.append(again)
      return card
    }
    if (current.phase === 'done' && !current.text) {
      card.append(
        el(
          'p',
          'call-ask__text is-muted',
          t('Nothing in this room’s earlier calls is about that. Try other words.')
        )
      )
      return card
    }
    card.append(textWithCitations(current))
    if (current.phase === 'done' && current.citations.length > 0) {
      card.append(el('p', 'call-ask__from', t('From')))
      const list = el('ol', 'call-ask__sources')
      list.append(
        ...each(
          current.citations,
          (citation, i) => source(current, citation, i),
          () => brokenItem('li', 'call-ask__item')
        )
      )
      card.append(list)
    }
    if (current.phase === 'done') {
      card.append(aiNotice('call-ask__foot'))
    }
    return card
  }

  // The answer's [n] as buttons that open the piece they read; numbers it made up stay text
  function textWithCitations(current) {
    const p = el('p', 'call-ask__text')
    const byN = new Map(current.citations.map((citation, i) => [citation.n, i]))
    const text = current.text.trim()
    let at = 0
    for (const match of text.matchAll(/\[(\d{1,2})\]/g)) {
      p.append(text.slice(at, match.index))
      const i = byN.get(Number(match[1]))
      if (i !== undefined) {
        const button = el('button', 'call-ask__cite mono', match[1])
        button.type = 'button'
        button.title = t('Show what it read')
        button.addEventListener(
          'click',
          safely(() => toggle(current, i))
        )
        p.append(button)
      } else if (current.phase !== 'done') p.append(match[0])
      at = match.index + match[0].length
    }
    p.append(text.slice(at))
    return p
  }

  function toggle(current, i) {
    current.open = current.open === i ? -1 : i
    draw()
    view.body.querySelectorAll('.call-ask__source')[i]?.focus()
  }

  // One cited piece: where it is from, and, opened, the lines the answer read
  function source(current, citation, i) {
    const open = current.open === i
    const day = shortDay(Number(textOf(citation.callId, 80).slice(0, 15)))
    const where =
      citation.kind === 'minutes'
        ? t('Minutes')
        : citation.kind === 'decisions'
          ? t('Decisions at {time}', { time: clock(citation.startMs) })
          : t('Transcript at {time}', { time: clock(citation.startMs) })
    const li = el('li', 'call-ask__item')
    const button = el('button', 'call-ask__source')
    button.type = 'button'
    button.setAttribute('aria-expanded', String(open))
    button.append(
      el('span', 'call-ask__n mono', String(numberOf(citation.n))),
      el('span', 'call-ask__where', t('Call, {day} · {where}', { day, where })),
      icon(open ? 'chevronDown' : 'chevronRight')
    )
    button.addEventListener(
      'click',
      safely(() => toggle(current, i))
    )
    li.append(button)
    if (open) {
      const quote = el('div', 'call-ask__quote')
      const lines = textOf(citation.text, 8000)
        .split('\n')
        .slice(1)
        .map((line) => line.replace(/^-\s+/, ''))
        .filter(Boolean)
      for (const line of lines) quote.append(el('p', 'call-ask__line', line))
      li.append(quote)
    }
    return li
  }

  function paintTab(content, panel) {
    panelNow = { roomId: panel.roomId, callId: panel.callId }
    const focused = view && document.activeElement === view.input
    const caret = focused ? [view.input.selectionStart, view.input.selectionEnd] : null
    if (view?.roomId !== panel.roomId) {
      view = build(panel.roomId)
      scheduleIndex(panel.roomId, 0)
    }
    content.replaceChildren(view.element)
    draw()
    if (focused) {
      queueMicrotask(
        safely(() => {
          view.input.focus()
          view.input.setSelectionRange(caret[0], caret[1])
        })
      )
    }
  }

  return {
    id: 'ask',
    get label() {
      return t('Ask') // the language of the moment it is read
    },
    order: 25,
    render(content, panel) {
      try {
        paintTab(content, panel)
      } catch (err) {
        report(err)
        content.replaceChildren(brokenItem('p', 'call-ins__empty'))
      }
    },
    opened(panel) {
      scheduleIndex(panel.roomId, 0) // up to date by the time the question is asked
      queueMicrotask(safely(() => view?.input.focus()))
    },
    // The call ended or another begins: nothing asked here carries over
    reset() {
      asking?.cancel()
      asking = null
      state = null
      view = null
      panelNow = null
    }
  }
}

function dot(kind) {
  return el('span', 'call-ask__dot' + (kind ? ' call-ask__dot--' + kind : ''))
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
