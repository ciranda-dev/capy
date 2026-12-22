import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { COUNT, TEXT } from '../../limits.js'
import { request } from '../../request.js'
import { attempt, each, listOf, numberOf, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { icon } from '../../ui/icons.js'
import { limitField } from '../../ui/limit.js'
import { toast } from '../../ui/toast.js'
import { clock } from './insights.js'
import { el, nameOf, personOf } from './poll-result.js'

const KEPT_CALLS = 4
const kept = new Map()
const seen = new Map()
const listeners = new Set()
let live = null
let after = null
let asks = 0

bus.on(
  'questions',
  safely((message) => {
    const callId = textOf(message.callId, 200)
    kept.delete(callId)
    kept.set(callId, {
      questions: listOf(message.questions)
        .slice(0, COUNT.questionsPerCall)
        .map(cleanQuestion)
        .filter(Boolean),
      moderates: message.moderates === true,
      anonymous: message.anonymous === true
    })
    for (const old of kept.keys()) {
      if (kept.size <= KEPT_CALLS) break
      if (old === live?.callId || old === after?.callId) continue
      kept.delete(old)
      seen.delete(old)
    }
    for (const board of [live, after]) {
      if (board?.callId === callId) attempt(() => board.update())
    }
    for (const fn of listeners) attempt(() => fn({ roomId: message.roomId, callId }))
  })
)
bus.on(
  'error',
  safely(({ request: type, roomId, message }) => {
    if (type === 'question-vote' || type === 'question-mark') {
      toast(t(textOf(message, 300)) || t('Couldn’t do that. Try again.'))
    }
    if (type !== 'get-questions') return
    for (const board of [live, after]) {
      if (board?.roomId !== roomId || kept.has(board.callId)) continue
      board.failed = true
      board.people = null
      attempt(() => board.update())
    }
  })
)

export function cleanQuestion(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null
  const answeredMs = numberOf(raw.answeredMs, 0)
  return {
    id: raw.id.slice(0, 64),
    text: textOf(raw.text, TEXT.question.max),
    anon: raw.anon === true,
    by: textOf(raw.by, 200),
    mine: raw.mine === true,
    votes: Math.max(0, numberOf(raw.votes, 0)),
    voted: raw.voted === true,
    answered: raw.answered === true,
    answeredMs: answeredMs > 0 ? answeredMs : null,
    hidden: raw.hidden === true,
    pinned: raw.pinned === true
  }
}

export function readQuestions(roomId, callId) {
  if (callId) bus.send('get-questions', { roomId, callId })
}

export function keptQuestions(callId) {
  return kept.get(callId)?.questions || null
}

export function onQuestions(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function seeQuestions(callId) {
  seen.set(callId, new Set(listOf(kept.get(callId)?.questions).map((question) => question.id)))
}

export function unseenQuestions(callId) {
  const done = seen.get(callId)
  return listOf(kept.get(callId)?.questions).some(
    (question) => !question.mine && !question.hidden && !done?.has(question.id)
  )
}

export function dropQuestions(roomId) {
  if (live?.roomId !== roomId) return
  forget(live, after)
  live = null
}

function forget(board, other) {
  if (!board || board.callId === other?.callId) return
  kept.delete(board.callId)
  seen.delete(board.callId)
}

export function renderQuestions(content, ctx) {
  try {
    if (live?.roomId !== ctx.roomId || live.callId !== ctx.callId) {
      forget(live, after)
      live = build(ctx.roomId, ctx.callId, { notes: false })
    }
    live.who = ctx.who
    const people = attempt(() => listOf(ctx.people()).length, 0)
    if (live.people !== people) {
      live.people = people
      readQuestions(ctx.roomId, ctx.callId)
    }
    content.replaceChildren(live.element)
    live.update()
    seeQuestions(ctx.callId)
  } catch (err) {
    report(err)
    content.replaceChildren(brokenItem('div', 'questions'))
  }
}

export function questionsTab(roomId, callId, { who, jump }) {
  if (after?.roomId !== roomId || after.callId !== callId) {
    forget(after, live)
    after = build(roomId, callId, { notes: true })
  }
  Object.assign(after, { who, jump })
  attempt(() => after.update())
  return after.element
}

function build(roomId, callId, { notes }) {
  const board = { roomId, callId, notes, who: null, jump: null, people: null, update }
  const element = el('div', 'questions' + (notes ? ' notes-questions' : ''))
  board.element = element
  if (!notes) {
    const head = el('header', 'call-ins__head')
    head.append(
      el('h2', 'call-ins__title', t('Questions')),
      el('span', 'call-ins__sub', t('Upvote the ones you want answered.'))
    )
    element.append(head)
  }
  const compose = composer(board)
  const empty = el('p', 'questions__empty')
  empty.hidden = true
  const list = el('ol', 'questions__list')
  const answered = el('section', 'questions__group')
  const answeredList = el('ol', 'questions__list')
  answered.append(el('h3', 'polls__title mono', t('ANSWERED')), answeredList)
  const hidden = el('details', 'questions__group questions__hidden')
  const hiddenTitle = el('summary', 'polls__title mono')
  const hiddenList = el('ol', 'questions__list')
  hidden.append(hiddenTitle, hiddenList)
  element.append(compose.element, empty, list, answered, hidden)

  function update() {
    const state = kept.get(callId)
    const all = state?.questions || []
    compose.update(state)
    const active = document.activeElement?.closest?.('.question [data-act]')
    const focus = active &&
      element.contains(active) && {
        id: active.closest('.question').dataset.id,
        act: active.dataset.act
      }
    const rows = (items) =>
      each(
        items,
        (question) => row(board, question, !!state?.moderates),
        () => brokenItem('li', 'question')
      )
    const done = all.filter((question) => !question.hidden && !question.pinned && question.answered)
    const gone = all.filter((question) => question.hidden)
    list.replaceChildren(
      ...rows(all.filter((question) => !question.hidden && (question.pinned || !question.answered)))
    )
    answeredList.replaceChildren(...rows(done))
    hiddenList.replaceChildren(...rows(gone))
    answered.hidden = done.length === 0
    hidden.hidden = gone.length === 0
    hiddenTitle.textContent = t('HIDDEN · {count}', { count: gone.length })
    empty.textContent =
      !state && board.failed
        ? t('Questions couldn’t be read. Open the tab again.')
        : notes
          ? t('Nobody asked a question in this call.')
          : t('No questions yet.')
    empty.hidden = state ? all.length > 0 : !board.failed
    if (focus) {
      const back = element.querySelector(
        `.question[data-id="${focus.id}"] [data-act="${focus.act}"]`
      )
      if (back && !back.closest('details:not([open])')) back.focus()
      else if (!hidden.hidden) hiddenTitle.focus()
      else compose.focus()
    }
  }

  return board
}

function composer(board) {
  const element = el('div', 'question-new')
  const line = el('div', 'question-new__row')
  const input = el('input', 'input question-new__input')
  input.type = 'text'
  input.autocomplete = 'off'
  input.dir = 'auto'
  input.placeholder = t('Ask a question')
  input.setAttribute('aria-label', t('Ask a question'))
  const send = el('button', 'btn btn--icon btn--primary question-new__send')
  send.type = 'button'
  send.setAttribute('aria-label', t('Ask'))
  send.title = t('Ask')
  send.append(icon('send'))
  line.append(input, send)
  const note = el('span', 'question-new__limit')
  const held = limitField(input, TEXT.question, note)
  const anon = el('label', 'check-row question-new__anon')
  const box = el('input', 'check')
  box.type = 'checkbox'
  anon.append(
    box,
    el('span', 'question-new__anon-text', t('Ask anonymously')),
    el(
      'span',
      'question-new__hint',
      t('Your name isn’t shown or saved. A host’s app passes it on.')
    )
  )
  anon.hidden = true
  element.append(line, note, anon)
  let sending = false

  const hint = anon.querySelector('.question-new__hint')
  const validate = () => {
    send.disabled = sending || !input.value.trim() || !held.ok()
    input.readOnly = sending
    box.disabled = sending
    element.setAttribute('aria-busy', String(sending))
    hint.textContent =
      sending && box.checked
        ? t('Waiting for a host’s app to pass it on…')
        : t('Your name isn’t shown or saved. A host’s app passes it on.')
  }
  input.addEventListener('input', safely(validate))
  input.addEventListener(
    'keydown',
    safely((event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        go()
      }
    })
  )
  send.addEventListener('click', safely(go))

  async function go() {
    if (send.disabled) return
    sending = true
    validate()
    const ask = 'question-' + ++asks
    try {
      await request(
        'question-ask',
        {
          roomId: board.roomId,
          request: ask,
          ...(board.callId && { callId: board.callId }),
          text: input.value.trim(),
          anon: box.checked
        },
        'question-asked',
        (message) => message.request === ask,
        box.checked ? 60000 : 30000
      )
      input.value = ''
      box.checked = false
      held.paint()
    } catch (err) {
      toast(err.message)
      if (err.message === t('Nobody in the call took the question yet. It may still show up')) {
        input.value = ''
        box.checked = false
      }
    } finally {
      sending = false
      validate()
    }
  }

  function update(state) {
    anon.hidden = !state?.anonymous && !box.checked
  }

  validate()
  return { element, update, focus: () => input.focus() }
}

function row(board, question, moderates) {
  const { roomId, callId } = board
  const item = el(
    'li',
    'question' +
      (question.pinned ? ' is-pinned' : '') +
      (question.answered ? ' is-answered' : '') +
      (question.hidden ? ' is-hidden' : '')
  )
  item.dataset.id = question.id
  const vote = el('button', 'btn btn--sm question__vote')
  vote.type = 'button'
  vote.dataset.act = 'vote'
  vote.disabled = question.hidden
  vote.setAttribute('aria-pressed', String(question.voted))
  vote.setAttribute('aria-label', t('Upvote ({count})', { count: question.votes }))
  vote.title = question.voted ? t('Take back your upvote') : t('Upvote')
  vote.append(icon('chevronUp'), el('span', 'question__count mono', String(question.votes)))
  vote.addEventListener(
    'click',
    safely(() =>
      bus.send('question-vote', { roomId, callId, id: question.id, up: !question.voted })
    )
  )
  const body = el('div', 'question__body')
  const text = el('p', 'question__text', question.text)
  text.dir = 'auto'
  text.translate = false
  const meta = el('p', 'question__meta')
  if (question.pinned) {
    const pinned = el('span', 'question__pinned')
    pinned.append(icon('pin'), document.createTextNode(t('Pinned|question')))
    meta.append(pinned)
  }
  meta.append(el('span', 'question__by', byline(board, question)))
  if (board.notes && question.answeredMs) {
    const moment = el(
      'button',
      'chip chip--btn chip--mono question__moment',
      t('Answered at {time}', { time: clock(question.answeredMs) })
    )
    moment.type = 'button'
    moment.title = t('Open the transcript at this moment')
    moment.addEventListener(
      'click',
      safely(() => board.jump?.(question.answeredMs, question.id))
    )
    meta.append(moment)
  }
  body.append(text, meta)
  item.append(vote, body)
  const mark = (fields) => () =>
    bus.send('question-mark', { roomId, callId, id: question.id, ...fields })
  if (moderates) {
    const actions = el('div', 'question__actions')
    actions.append(
      action(
        'answered',
        'check',
        t('Answered'),
        question.answered,
        mark({ answered: !question.answered })
      ),
      action('pinned', 'pin', t('Pin'), question.pinned, mark({ pinned: !question.pinned })),
      action(
        'hidden',
        question.hidden ? 'eye' : 'eyeOff',
        question.hidden ? t('Show') : t('Hide'),
        null,
        mark({ hidden: !question.hidden })
      )
    )
    meta.append(actions)
  } else if (question.mine && !question.anon && !question.hidden) {
    const withdraw = el('button', 'btn btn--sm btn--quiet question__withdraw', t('Withdraw'))
    withdraw.type = 'button'
    withdraw.dataset.act = 'withdraw'
    withdraw.setAttribute('aria-label', t('Withdraw your question'))
    withdraw.addEventListener('click', safely(mark({ hidden: true })))
    meta.append(withdraw)
  }
  return item
}

function action(act, name, label, pressed, run) {
  const button = el('button', 'btn btn--icon btn--sm btn--quiet question__act')
  button.type = 'button'
  button.dataset.act = act
  button.setAttribute('aria-label', label)
  button.title = label
  if (pressed !== null) button.setAttribute('aria-pressed', String(pressed))
  button.append(icon(name))
  button.addEventListener('click', safely(run))
  return button
}

function byline(board, question) {
  if (question.anon) return question.mine ? t('You, anonymously') : t('Anonymous')
  if (question.mine) return t('You')
  return nameOf(personOf(board.who, question.by))
}
