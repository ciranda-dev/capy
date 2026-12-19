// The Agenda tab's cards: the item on now, the smart agenda's hint, what was not covered, the list
// and the field to add an item
import { icon } from '../../ui/icons.js'
import { avatar } from '../../ui/avatar.js'
import { clock } from './insights.js'
import * as found from '../../found.js'
import { putOnNext, nextToEdit } from './next-meeting.js'
import { meetingOf as scheduled } from '../schedule/state.js'
import {
  timerOf,
  itemTime,
  ended,
  undiscussed,
  voteFor,
  tallyOf,
  moved,
  completed,
  ending,
  added,
  nextUndone
} from './agenda-model.js'
import { t } from '../../i18n.js'
import { brokenItem } from '../../ui/broken.js'
import { aiNoticeText } from '../../ui/ai-notice.js'
import { each, numberOf, safely, textOf } from '../../safe.js'
import { TEXT, COUNT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import {
  approximate,
  meetingOfCall,
  nameOf,
  nowOf,
  people,
  personOf,
  save,
  scheduleFrom,
  vote
} from './agenda-state.js'

const DOTS = 8 // voters drawn as dots; more people show the count alone

export function currentCard(agenda, ctx) {
  const card = el('section', 'agenda-now')
  if (agenda.current < 0) {
    const first = agenda.items.findIndex((item) => !item.done)
    card.classList.add('is-idle')
    if (ended(agenda)) {
      // Over: it was started and nothing is on
      const left = undiscussed(agenda).length
      card.append(
        el('span', 'agenda-now__eyebrow mono', t('AGENDA ENDED')),
        el(
          'p',
          'agenda-now__title',
          left > 0
            ? t('{done} of {total} covered', { done: done(agenda), total: agenda.items.length })
            : t('Everything on the agenda was covered')
        )
      )
      if (first !== -1) {
        const resume = el('button', 'btn agenda-now__start')
        resume.type = 'button'
        resume.append(icon('play'), document.createTextNode(t('Pick it up again')))
        resume.addEventListener(
          'click',
          safely(() => save(ctx, moved(agenda, first, nowOf(ctx.callId))))
        )
        card.append(resume)
      }
      return card
    }
    const start = el('button', 'btn btn--primary agenda-now__start')
    start.type = 'button'
    start.append(icon('play'), document.createTextNode(t('Start the agenda')))
    start.addEventListener(
      'click',
      safely(() => save(ctx, moved(agenda, first === -1 ? 0 : first, nowOf(ctx.callId))))
    )
    card.append(
      el('span', 'agenda-now__eyebrow mono', t('NOT STARTED')),
      el('p', 'agenda-now__title', agenda.items[first === -1 ? 0 : first].title),
      start
    )
    return card
  }
  const item = agenda.items[agenda.current]
  const timer = timerOf(agenda, nowOf(ctx.callId))
  if (!timer) throw new Error('The agenda has no item on')
  card.classList.toggle('is-over', timer.over)
  const owner = item.owner ? personOf(ctx.who, item.owner) : null
  const prev = el('button', 'btn btn--icon agenda-now__prev')
  prev.type = 'button'
  prev.setAttribute('aria-label', t('Previous item'))
  prev.title = t('Previous item')
  prev.append(icon('chevronLeft'))
  prev.disabled = agenda.current === 0
  prev.addEventListener(
    'click',
    safely(() => save(ctx, moved(agenda, agenda.current - 1, nowOf(ctx.callId))))
  )
  const next = el('button', 'btn btn--primary agenda-now__next')
  next.type = 'button'
  const last = nextUndone(agenda, agenda.current) === -1
  next.append(icon('check'), document.createTextNode(last ? t('Done · finish') : t('Done · next')))
  next.addEventListener(
    'click',
    safely(() => save(ctx, completed(agenda, agenda.current, nowOf(ctx.callId))))
  )
  const bar = el('span', 'agenda-now__bar')
  const fill = el('i')
  fill.style.width = barWidth(timer) + '%'
  bar.append(fill)
  card.append(
    el(
      'span',
      'agenda-now__eyebrow mono',
      t('NOW · {current} OF {total}', { current: agenda.current + 1, total: agenda.items.length })
    ),
    el('p', 'agenda-now__title', item.title)
  )
  if (owner) {
    const by = el('span', 'agenda-now__owner')
    by.append(
      avatar({
        key: textOf(owner.key, 200),
        name: textOf(owner.name, 120) || textOf(owner.tag, 20),
        look: numberOf(owner.look, 0),
        size: 20
      }),
      document.createTextNode(
        owner.me ? t('You lead it') : t('{name} leads it', { name: nameOf(owner) })
      )
    )
    card.append(by)
  }
  if (item.notes) card.append(el('p', 'agenda-now__notes', item.notes))
  // Right under the title, so it shows without scrolling when an item runs over
  card.append(overSlot(agenda, timer, ctx))
  const row = el('div', 'agenda-now__row')
  row.append(
    el('span', 'agenda-now__timer mono', timerText(timer, approximate(ctx.callId))),
    prev,
    next
  )
  card.append(bar, row)
  // Ends the agenda with items left (they are listed as not covered)
  if (agenda.items.some((entry, i) => !entry.done && i !== agenda.current)) {
    const end = el('button', 'btn btn--sm btn--quiet agenda-now__end', t('End the agenda here'))
    end.type = 'button'
    end.addEventListener(
      'click',
      safely(() => save(ctx, ending(agenda, nowOf(ctx.callId))))
    )
    card.append(end)
  }
  return card
}

// The smart agenda: which item the talk is on, noticed by the AI on this computer. It
// only ever suggests: "this sounds like item 4" has a button that makes the agenda's normal move
// to it, and nothing moves until somebody clicks. The box keeps its height, with or without a
// suggestion. Not drawn when this computer has no model or it is switched off
export function smartStrip(agenda, ctx) {
  if (!found.enabled('agenda') || found.unavailable()) return null
  const suggested = found.followHint(ctx.callId, agenda)
  // a suggestion for an item this agenda doesn't have is none
  const hint = suggested && agenda.items[suggested.index] ? suggested : null
  const strip = el('div', 'agenda-smart' + (hint ? ' has-hint' : ''))
  strip.setAttribute('role', 'status')
  const text = el('div', 'agenda-smart__text')
  const actions = el('div', 'actions agenda-smart__actions')
  if (hint) {
    text.append(
      el(
        'strong',
        'agenda-smart__line',
        t('This sounds like item {n} · {title}', {
          n: hint.index + 1,
          title: agenda.items[hint.index].title
        })
      ),
      el(
        'span',
        'agenda-smart__sub',
        t('{name} · {time} said', { name: textOf(hint.name, 120), time: clockOf(hint.momentMs) })
      )
    )
    const go = el('button', 'btn btn--sm btn--primary agenda-smart__go')
    go.type = 'button'
    go.textContent = t('Go to item {n}', { n: hint.index + 1 })
    go.addEventListener(
      'click',
      safely(() => {
        found.followMoved(ctx.callId)
        save(ctx, moved(agenda, hint.index, nowOf(ctx.callId)))
      })
    )
    const no = el('button', 'btn btn--sm btn--quiet agenda-smart__no')
    no.type = 'button'
    no.textContent = t('Not now')
    no.addEventListener(
      'click',
      safely(() => found.dismissFollow(ctx.callId, hint.index))
    )
    actions.append(no, go)
    strip.title = aiNoticeText() // the box keeps its height, so the notice is its tooltip
    strip.append(text, actions)
    return strip
  }
  text.append(
    el('strong', 'agenda-smart__line', t('Smart agenda is listening')),
    el('span', 'agenda-smart__sub mono', t('AI ON THIS COMPUTER'))
  )
  strip.append(text, actions)
  return strip
}

// The place for the over-time warning and its vote. It is always there, the same size: the quiet
// line shows while the item is within its minutes, the warning once it is over, in the same box,
// so nothing around it moves when an item runs over
function overSlot(agenda, timer, ctx) {
  const slot = el('div', 'agenda-now__over')
  const quiet = el(
    'p',
    'agenda-now__quiet',
    timer.planned > 0
      ? t('{minutes} min planned. If it runs over, anyone can ask to move on.', {
          minutes: timer.item.minutes
        })
      : t('No time set for this item.')
  )
  const warn = el('div', 'agenda-now__warn')
  warn.setAttribute('role', 'status')
  const list = people.get(ctx.callId) || []
  const tally = tallyOf(agenda, list)
  const mine = list.find((person) => person.me)
  const stint = voteFor(agenda)
  const voted = !!stint && mine?.moveOn?.item === stint.item && mine?.moveOn?.since === stint.since
  const button = el('button', 'btn btn--sm agenda-now__move')
  button.type = 'button'
  button.setAttribute('aria-pressed', String(voted))
  button.append(icon(voted ? 'check' : 'skip'), document.createTextNode(t('Move on')))
  button.addEventListener(
    'click',
    safely(() => vote(ctx, agenda))
  )
  const dots = el('span', 'agenda-now__dots')
  dots.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < Math.min(tally.total, DOTS); i++) {
    dots.append(el('i', i < tally.voters.length ? 'is-on' : ''))
  }
  const count = el(
    'span',
    'agenda-now__count mono',
    t('{votes} of {needed} needed', { votes: tally.voters.length, needed: tally.needed })
  )
  count.title = t('Votes to move on: more than half of the people in the call')
  warn.append(
    el('span', 'agenda-now__warn-text', timer.over ? overText(timer) : ''),
    el('span', 'agenda-now__vote')
  )
  warn.lastChild.append(button, dots, count)
  slot.append(quiet, warn)
  return slot
}

// "Standup: 10 min over", or "… is over time" in its first minute
export function overText(timer) {
  const minutes = Math.floor(timer.overBy / 60000)
  return minutes >= 1
    ? t('{title}: {minutes} min over', { title: timer.item.title, minutes })
    : t('{title} is over time', { title: timer.item.title })
}

// What the agenda ended with, nobody got to: the list, and what to do with it
export function leftBox(agenda, ctx) {
  const left = undiscussed(agenda)
  const box = el('section', 'agenda-left')
  box.append(
    el('span', 'agenda-now__eyebrow mono', t('NOT COVERED · {count}', { count: left.length })),
    ...each(
      left,
      (item) => el('p', 'agenda-left__item', item.title),
      () => brokenItem('p', 'agenda-left__item')
    )
  )
  const meeting = meetingOfCall(ctx.callId)
  const row = el('div', 'agenda-left__row')
  const onNext = meeting ? nextToEdit(ctx.roomId, meeting.id, meeting.date) : null
  if (onNext) {
    const put = el('button', 'btn btn--sm')
    put.type = 'button'
    put.textContent = t('Put on the next meeting')
    put.addEventListener(
      'click',
      safely(() => putOnNext(ctx.roomId, meeting.id, meeting.date, left))
    )
    row.append(put)
  } else if (meeting && scheduled(ctx.roomId, meeting.id)?.repeat?.freq !== 'none') {
    row.append(
      el('p', 'agenda-left__note', t('They will be offered at the next meeting, under Last time.'))
    )
  } else {
    const next = el('button', 'btn btn--sm')
    next.type = 'button'
    next.textContent = t('Schedule the next one')
    next.addEventListener(
      'click',
      safely(() => scheduleFrom(ctx, left))
    )
    row.append(next)
  }
  box.append(row)
  return box
}

export function list(agenda, ctx) {
  const ol = el('ol', 'agenda-list')
  const rows = each(
    agenda.items,
    (item, i) => {
      if (item.bad) throw new Error('An agenda item is not an object')
      const li = el(
        'li',
        'agenda-list__item' +
          (i === agenda.current ? ' is-current' : '') +
          (item.done ? ' is-done' : '')
      )
      const check = el('button', 'check agenda-list__check')
      check.type = 'button'
      check.setAttribute('role', 'checkbox')
      check.setAttribute('aria-checked', String(item.done))
      check.setAttribute(
        'aria-label',
        item.done
          ? t('Not done: {item}', { item: item.title })
          : t('Done: {item}', { item: item.title })
      )
      if (item.done) check.append(icon('check'))
      check.addEventListener(
        'click',
        safely(() => {
          if (!item.done && i === agenda.current) save(ctx, completed(agenda, i, nowOf(ctx.callId)))
          else save(ctx, toggled(agenda, i))
        })
      )
      const name = el('button', 'agenda-list__title', item.title)
      name.type = 'button'
      name.title = t('Talk about this now')
      name.addEventListener(
        'click',
        safely(() => {
          if (i !== agenda.current) save(ctx, moved(agenda, i, nowOf(ctx.callId)))
        })
      )
      const minutes = el('span', 'agenda-list__min mono')
      const approx = i === agenda.current && approximate(ctx.callId)
      paintTime(minutes, itemTime(agenda, i, nowOf(ctx.callId)), item, approx)
      li.append(check, name, minutes)
      return li
    },
    () => brokenItem('li', 'agenda-list__item')
  )
  ol.append(...rows)
  return ol
}

// An item's time in the list: what it has left, what it ran, or what it was planned. `approx`:
// the item on started before this device saw it, so its time is said in whole minutes, "about"
export function paintTime(element, time, item, approx = false) {
  element.classList.toggle('is-over', time.kind === 'over' || time.kind === 'over-done')
  const plan = item.minutes ? ' / ' + t('{minutes} min', { minutes: item.minutes }) : ''
  const say = (ms) => (approx ? about(ms) : clockOf(ms))
  if (time.kind === 'left') element.textContent = t('{time} left', { time: say(time.ms) })
  else if (time.kind === 'over') element.textContent = t('+{time} over', { time: say(time.ms) })
  else if (time.kind === 'spent' || time.kind === 'over-done') {
    element.textContent = clockOf(time.ms) + plan
  } else if (time.kind === 'plan') {
    element.textContent = t('{minutes} min', { minutes: item.minutes })
  } else element.textContent = ''
}

function toggled(agenda, index) {
  const items = agenda.items.map((item) => ({ ...item, bad: undefined }))
  items[index].done = !items[index].done
  return { items, current: agenda.current, since: agenda.since }
}

export function adder(agenda, ctx) {
  // An agenda has 30 items at most: at its 30th, this says so where the field was
  if ((agenda?.items?.length || 0) >= COUNT.agendaItems) {
    return el(
      'p',
      'agenda-add__full',
      t('An agenda has up to {count} items', { count: COUNT.agendaItems })
    )
  }
  const form = el('form', 'agenda-add')
  const input = el('input', 'input agenda-add__input')
  input.type = 'text'
  input.placeholder = t('Add an item…')
  input.setAttribute('aria-label', t('Add an agenda item'))
  const add = el('button', 'btn btn--icon agenda-add__btn')
  add.type = 'submit'
  add.setAttribute('aria-label', t('Add'))
  add.title = t('Add')
  add.append(icon('plus'))
  form.append(input, add)
  // An item's title is 120 at most, said near it and past it under the field
  const limit = el('span', 'agenda-add__limit')
  const held = limitField(input, TEXT.agendaTitle, limit)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    safely(() => {
      const title = input.value.trim()
      if (!title || !held.ok()) return
      const next = added(agenda, {
        id: Math.random().toString(36).slice(2, 10),
        title,
        minutes: 5,
        owner: null,
        notes: '',
        done: false,
        spent: 0
      })
      if (next) save(ctx, next)
    })()
  })
  const wrap = el('div', 'agenda-add__wrap')
  wrap.append(form, limit)
  return wrap
}

// ---- Words

export function done(agenda) {
  return agenda.items.filter((item) => item.done).length
}

export function planned(agenda) {
  return agenda.items.reduce((sum, item) => sum + item.minutes, 0)
}

// The countdown: what is left of the item's minutes, then how far past them it is; in whole
// minutes, "about", when it is approximate
export function timerText({ elapsed, planned: plan, over }, approx = false) {
  const say = (ms) => (approx ? about(ms) : clockOf(ms))
  if (!plan) return say(elapsed)
  return over
    ? t('+{time} over', { time: say(elapsed - plan) })
    : t('{time} left', { time: say(plan - elapsed) })
}

// A time this device can't read to the second: "about 4 min"
function about(ms) {
  return t('about {count} min', { count: Math.max(1, Math.round(numberOf(ms, 0) / 60000)) })
}

export function barWidth({ elapsed, planned: plan }) {
  return plan ? Math.min(100, Math.max(0, numberOf(elapsed / plan, 0) * 100)) : 0
}

// A time on the clock, never 'NaN:NaN' and never below zero
function clockOf(ms) {
  return clock(Math.max(0, numberOf(ms, 0)))
}

export function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
