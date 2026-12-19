// The Agenda tab of the call's side panel: the item on now counting down its own minutes
// (green, then amber once it runs over them), Done to move to the next, the one before, the
// whole list to check off, and an item added on the fly; above them "Last time" and the
// call's round (call/round.js). The agenda is the meeting's the call was joined from (or
// one of its own, for a call that isn't a meeting); its state is a signed record in the room, so
// everyone in the call sees it move, and whoever joins late gets it. Nobody runs it: anyone
// moves it, and what two people do at once settles the same on every device (the later record in
// the room's log wins).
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

const folds = new Map() // room id -> { round, breakout }: their folded cards, kept across draws

// Draws the tab into `content`. who(key) → { name, tag, look, me }
export function renderAgenda(content, args) {
  try {
    drawAgenda(content, args)
  } catch (err) {
    // the tab never goes blank: it says so, and the next draw tries again
    report(err)
    content.replaceChildren(brokenItem('div', 'agenda'))
  }
}

// One part of the tab: what `draw` makes, or a note in its place when it can't (reported once)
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
  // A standup's check-in, answers one person at a time, over the agenda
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
  // The round goes above the agenda: it is the call's, with or without one
  // and the breakout rooms under it, the call's too. Each is a folded card: closed
  // until it is opened or runs, and open by itself when the call has no agenda to show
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
  // "Last time" is the first thing the tab shows, for a meeting that repeats
  const last = part(() => lastTime(ctx, meeting), 'div', 'agenda-last')
  if (last) view.prepend(last)
  // The smart agenda's box goes next, where a suggestion is seen at once: under "Last time"
  // when there is one, which stays the first thing the tab shows
  const smart =
    agenda && agenda.items.length
      ? part(() => smartStrip(agenda, { roomId, callId }), 'div', 'agenda-smart')
      : null
  if (smart && last) last.after(smart)
  else if (smart) view.prepend(smart)
  content.replaceChildren(head, view)
}

// A card of the call's (the round, the breakout rooms) behind a summary row: the same fold every
// draw, so a person's open or closed stays. It opens by itself when its card starts running (the
// card loses .is-idle) and, the first time, when there is no agenda; it never closes by itself
function folded(roomId, kind, label, card, hasAgenda) {
  let room = folds.get(roomId)
  if (!room) folds.set(roomId, (room = {}))
  let fold = room[kind]
  const running = !card.classList.contains('is-idle')
  // a new call draws a new card (the last one's went with it): a new fold for it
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

// A card of the call's asked for from the call's More (the breakout rooms): it opens, comes
// into view in the side panel, and the keyboard goes to it. False when the tab hasn't drawn it.
// Only the panel scrolls (ui/scroll-within.js), never the call's header, stage and bar with it,
// and the card opens at once, so what comes into view is the whole of it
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

// The card is asked for once per call and kept, so drawing the tab again doesn't ask again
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

// Updates the running timer without drawing the tab again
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
