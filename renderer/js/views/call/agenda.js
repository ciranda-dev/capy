import { bringIntoView } from '../../ui/scroll-within.js'
import { callSection } from '../schedule/checkin.js'
import { roundCard } from './round.js'
import { lastTimeCard, hasLastTime } from './last-time.js'
import { timerOf, itemTime, ended, undiscussed } from './agenda-model.js'
import { breakoutCard } from './breakout.js'
import { t } from '../../i18n.js'
import { disclosure } from '../../ui/disclosure.js'
import { brokenItem } from '../../ui/broken.js'
import { attempt, report } from '../../safe.js'
import { addLeft, approximate, cards, nowOf, states } from './agenda-state.js'
export { agendaOf, meetingOfCall, onAgenda } from './agenda-state.js'
import {
  adder,
  barWidth,
  currentCard,
  done,
  el,
  leftBox,
  list,
  overText,
  paintTime,
  planned,
  smartStrip,
  timerText
} from './agenda-cards.js'

const folds = new Map()

export function renderAgenda(content, args) {
  try {
    drawAgenda(content, args)
  } catch (err) {
    report(err)
    content.replaceChildren(brokenItem('div', 'agenda'))
  }
}

function part(draw, tag = 'div', className = '') {
  try {
    return draw()
  } catch (err) {
    report(err)
    return brokenItem(tag, className)
  }
}

function drawAgenda(content, { roomId, callId, who }) {
  const state = callId ? states.get(callId) : null
  const agenda = state?.agenda || null
  const head = el('header', 'call-ins__head')
  head.append(
    el('h2', 'call-ins__title', state?.meeting?.title || t('Agenda')),
    el(
      'span',
      'call-ins__since',
      agenda
        ? t('{done} of {total} done · {minutes} min planned', {
            done: done(agenda),
            total: agenda.items.length,
            minutes: planned(agenda)
          })
        : t('what this call is about, item by item')
    )
  )
  const view = el('div', 'agenda')
  const meeting = state?.meeting
  if (callId && meeting?.template === 'standup') {
    view.append(
      part(() =>
        callSection({
          roomId,
          meetingId: meeting.id,
          occurrence: meeting.date,
          title: meeting.title
        })
      )
    )
  }
  if (!callId) {
    content.replaceChildren(head, el('p', 'call-ins__empty', t('The call is still starting…')))
    return
  }
  const ctx = { roomId, callId, who }
  if (agenda && agenda.items.length) {
    view.append(
      part(() => currentCard(agenda, ctx), 'section', 'agenda-now'),
      part(() => list(agenda, ctx), 'div', 'agenda-list')
    )
    if (ended(agenda) && undiscussed(agenda).length > 0) {
      view.append(part(() => leftBox(agenda, ctx), 'section', 'agenda-left'))
    }
  } else {
    view.append(
      el(
        'p',
        'call-ins__empty',
        state?.meeting
          ? t('No agenda yet. Add what to talk about.')
          : t('No agenda yet. Add what to talk about.')
      )
    )
  }
  view.append(part(() => adder(agenda, ctx), 'div', 'agenda-add'))
  const hasAgenda = !!(agenda && agenda.items.length)
  view.prepend(
    part(() =>
      folded(
        roomId,
        'round',
        t('Round'),
        roundCard({ roomId, who, meeting: state?.meeting }),
        hasAgenda
      )
    ),
    part(() =>
      folded(roomId, 'breakout', t('Breakout rooms'), breakoutCard({ roomId, who }), hasAgenda)
    )
  )
  const last = part(() => lastTime(ctx, meeting), 'div', 'agenda-last')
  if (last) view.prepend(last)
  const smart =
    agenda && agenda.items.length
      ? part(() => smartStrip(agenda, { roomId, callId }), 'div', 'agenda-smart')
      : null
  if (smart && last) last.after(smart)
  else if (smart) view.prepend(smart)
  content.replaceChildren(head, view)
}

function folded(roomId, kind, label, card, hasAgenda) {
  let room = folds.get(roomId)
  if (!room) folds.set(roomId, (room = {}))
  let fold = room[kind]
  const running = !card.classList.contains('is-idle')
  if (!fold || fold.card !== card) {
    fold = disclosure({ summary: label, className: 'agenda-fold agenda-fold--' + kind })
    fold.card = card
    fold.running = false
    if (!hasAgenda) fold.open()
    room[kind] = fold
  }
  if (running && !fold.running) fold.open()
  fold.running = running
  fold.element.classList.toggle('is-running', running)
  if (card.parentElement !== fold.body) fold.body.replaceChildren(card)
  return fold.element
}

export function revealFold(roomId, kind) {
  const fold = folds.get(roomId)?.[kind]
  if (!fold?.element?.isConnected) return false
  fold.element.classList.add('is-instant')
  fold.open()
  bringIntoView(fold.element, { within: fold.element.closest('.call-ins') })
  fold.element.querySelector('.disclosure__summary')?.focus({ preventScroll: true })
  window.requestAnimationFrame(() => fold.element.classList.remove('is-instant'))
  return true
}

function lastTime({ roomId, callId, who }, meeting) {
  if (!meeting || !hasLastTime(roomId, meeting.id)) return null
  if (!cards.has(callId)) {
    const card = lastTimeCard({
      roomId,
      meetingId: meeting.id,
      occurrence: meeting.date,
      who,
      agendaTitles: () => (states.get(callId)?.agenda?.items || []).map((item) => item.title),
      onAdd: (items) => addLeft({ roomId, callId }, items)
    })
    cards.set(callId, card)
  }
  return cards.get(callId)?.element || null
}

export function tickAgenda(content, callId) {
  attempt(() => tick(content, callId))
}

function tick(content, callId) {
  const state = states.get(callId)
  const timer = timerOf(state?.agenda, nowOf(callId))
  const element = content?.querySelector('.agenda-now__timer')
  if (!timer || !element) return
  element.textContent = timerText(timer, approximate(callId))
  const card = element.closest('.agenda-now')
  card?.classList.toggle('is-over', timer.over)
  const bar = card?.querySelector('.agenda-now__bar i')
  if (bar) bar.style.width = barWidth(timer) + '%'
  const warn = card?.querySelector('.agenda-now__warn-text')
  if (warn && timer.over) warn.textContent = overText(timer)
  const current = content.querySelector('.agenda-list__item.is-current .agenda-list__min')
  if (current) {
    const time = itemTime(state.agenda, state.agenda.current, nowOf(callId))
    paintTime(current, time, timer.item, approximate(callId))
  }
}
