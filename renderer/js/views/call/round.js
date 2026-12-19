// The call's round, at the top of the Agenda tab: everyone in the call speaks in turn, for
// 1 to 2 minutes each (picked before it starts), in an order drawn at random that is the same on
// every device. Nobody hosts it: anyone presses Next, Skip, pause or End. The worker keeps the
// state in the call's presence (workers/lib/round.js) and sends it here as `round` messages;
// this file only draws it. The card is made once and updated in place, so it keeps its size
// whatever the timer says (green, amber with 20 s left, red once the time is up) and the button
// you pressed keeps its focus.
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { avatar } from '../../ui/avatar.js'
import { brokenItem } from '../../ui/broken.js'
import { clock } from './insights.js'
import { entriesOf, onCheckins } from '../schedule/checkin.js'
import { t } from '../../i18n.js'
import { attempt, each, listOf, numberOf, report, safely, textOf } from '../../safe.js'

const CHOICES = [60, 90, 120] // seconds each, as workers/lib/round.js offers them
const MAX_ORDER = 200
const MAX_SECS = 3600

const rounds = new Map() // room id -> the round as the worker sent it, with `since`
const cards = new Map() // room id -> its card: { element, update(), tick(), ctx }
let choice = 60 // the time each gets that the next round will be started with

// The round as the worker sent it, in a shape that can be drawn whatever a peer's app put in it
// (it travels in the call's presence): the order is a list of keys, the turn is a number and the
// times are finite. null when it isn't a round at all
function cleanRound(raw) {
  if (!raw || typeof raw !== 'object') return null
  const order = listOf(raw.order)
    .filter((key) => typeof key === 'string')
    .slice(0, MAX_ORDER)
  const turn = Math.max(0, Math.floor(numberOf(raw.turn, 0)))
  return {
    ...raw,
    gen: textOf(raw.gen, 50),
    order,
    turn,
    current: typeof raw.current === 'string' ? raw.current : (order[turn] ?? ''),
    paused: raw.paused === true,
    finished: raw.finished === true,
    secs: Math.min(MAX_SECS, Math.max(1, numberOf(raw.secs, 60))),
    warnMs: Math.max(0, numberOf(raw.warnMs, 20000)),
    elapsed: Math.max(0, numberOf(raw.elapsed, 0))
  }
}

bus.on(
  'round',
  safely(({ roomId, round: sent }) => {
    const round = attempt(() => cleanRound(sent), null)
    if (round) {
      const now = Date.now()
      rounds.set(roomId, { ...round, since: now - round.elapsed })
    } else {
      rounds.delete(roomId)
    }
    attempt(() => cards.get(roomId)?.update())
  })
)

// Who `key` is, always something that can be drawn: a lookup that fails gives a nameless face
function personOf(who, key) {
  const person = attempt(() => who(key), null)
  if (person && typeof person === 'object') return person
  const tag = textOf(key, 8)
  return { key: tag, name: '', tag, look: 0, photo: null, me: false }
}

function nameOf(person) {
  return textOf(person.name, 120) || '#' + textOf(person.tag, 20)
}

function faceOf(person, label, size) {
  return avatar({
    key: textOf(person.key, 200),
    name: label,
    look: numberOf(person.look, 0),
    photo: person.photo,
    size
  })
}

// The blockers this person wrote in the daily check-in for the call's meeting, as one line
// of text, or null when the call is not a standup occurrence or they wrote none
export function blockerOf(roomId, meeting, key) {
  if (!meeting || !key) return null
  return attempt(() => {
    const entry = listOf(entriesOf(roomId, meeting.id, meeting.date)).find((e) => e?.key === key)
    const lines = textOf(entry?.blockers, 5000).split('\n').filter(Boolean)
    return lines.length ? lines.join(' · ') : null
  }, null)
}

onCheckins(
  safely(() => {
    for (const roomId of cards.keys()) refreshRound(roomId)
  })
)

// Draws a card again after something it shows changed outside the round (a check-in arrived)
export function refreshRound(roomId) {
  attempt(() => cards.get(roomId)?.update())
}

export function roundOf(roomId) {
  return rounds.get(roomId) || null
}

// How the timer stands: { elapsed, total, left, phase: 'ok' | 'warn' | 'over' } or null
export function timerOf(round, now = Date.now()) {
  if (!round || round.finished) return null
  const elapsed = round.paused
    ? Math.max(0, numberOf(round.elapsed, 0))
    : Math.max(0, now - numberOf(round.since, now))
  const total = Math.max(1, numberOf(round.secs, 60)) * 1000
  const warnMs = Math.max(0, numberOf(round.warnMs, 20000))
  const phase = elapsed >= total ? 'over' : elapsed >= total - warnMs ? 'warn' : 'ok'
  return { elapsed, total, left: total - elapsed, phase }
}

// The card for a room's call, to put in the Agenda tab. The same element every time, so its
// buttons keep their focus. who(key) → { name, tag, look, photo, me }
export function roundCard({ roomId, who, meeting = null }) {
  try {
    let card = cards.get(roomId)
    if (!card) {
      card = build(roomId)
      cards.set(roomId, card)
    }
    card.ctx.who = who
    card.ctx.meeting = meeting
    card.update()
    return card.element
  } catch (err) {
    // the tab keeps its other parts: this one says it couldn't be shown, and is built again
    report(err)
    cards.delete(roomId)
    return brokenItem('section', 'round')
  }
}

export function tickRound(roomId) {
  attempt(() => cards.get(roomId)?.tick())
}

export function dropRound(roomId) {
  cards.delete(roomId)
  rounds.delete(roomId)
}

function build(roomId) {
  const ctx = { who: null, meeting: null }
  const element = el('section', 'round is-idle')
  element.setAttribute('aria-label', t('Round'))

  const eyebrow = el('span', 'round__eyebrow mono', t('ROUND'))
  const end = el('button', 'btn btn--sm btn--quiet round__end', t('End round'))
  end.type = 'button'
  end.addEventListener(
    'click',
    safely(() => act('stop'))
  )
  const head = el('div', 'round__head')
  head.append(eyebrow, end)

  // Before it starts (and once it is over): how long each gets, and Start
  const idle = el('div', 'round__idle')
  const lead = el('p', 'round__lead')
  // a choice of three, one on: the standard's segmented control
  const times = el('div', 'seg round__times')
  times.setAttribute('role', 'radiogroup')
  times.setAttribute('aria-label', t('Time for each person'))
  const timeButtons = new Map()
  for (const secs of CHOICES) {
    const button = el('button', 'seg__item round__time', timeLabel(secs))
    button.type = 'button'
    button.setAttribute('role', 'radio')
    button.addEventListener(
      'click',
      safely(() => pick(secs))
    )
    timeButtons.set(secs, button)
    times.append(button)
  }
  times.addEventListener(
    'keydown',
    safely((event) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(event.key)) return
      event.preventDefault()
      const step = /Left|Up/.test(event.key) ? -1 : 1
      const at = CHOICES.indexOf(choice)
      pick(CHOICES[(at + step + CHOICES.length) % CHOICES.length])
      timeButtons.get(choice).focus()
    })
  )
  const start = el('button', 'btn btn--primary round__start')
  start.type = 'button'
  start.addEventListener(
    'click',
    safely(() => bus.send('round-start', { roomId, secs: choice }))
  )
  idle.append(lead, times, start)
  function pick(secs) {
    choice = secs
    paintChoice()
  }
  function paintChoice() {
    for (const [secs, button] of timeButtons) {
      button.setAttribute('aria-checked', String(secs === choice))
      button.tabIndex = secs === choice ? 0 : -1
    }
  }

  // While it goes: whose turn it is, their blocker, the timer, the controls and the order
  const run = el('div', 'round__run')
  const speaker = el('div', 'round-speaker')
  let speakerKey = null
  const face = el('span', 'round-speaker__face')
  const who = el('span', 'round-speaker__who')
  const name = el('span', 'round-speaker__name')
  const sub = el('span', 'round-speaker__sub mono')
  who.append(name, sub)
  speaker.append(face, who)
  const blocker = el('p', 'round-blocker')
  const blockerLabel = el('span', 'round-blocker__label mono', t('BLOCKER'))
  const blockerText = el('span', 'round-blocker__text')
  blocker.append(blockerLabel, blockerText)
  const bar = el('span', 'round__bar')
  const fill = el('i')
  bar.append(fill)
  const time = el('span', 'round__time-left mono')
  time.setAttribute('role', 'timer')
  const status = el('span', 'round__status')
  const clockRow = el('div', 'round__clock')
  clockRow.append(time, status)
  const pauseButton = el('button', 'btn btn--sm btn--icon round__pause')
  pauseButton.type = 'button'
  pauseButton.addEventListener(
    'click',
    safely(() => act(rounds.get(roomId)?.paused ? 'resume' : 'pause'))
  )
  const skip = el('button', 'btn btn--sm round__skip')
  skip.type = 'button'
  skip.append(icon('skip'), document.createTextNode(t('Skip')))
  skip.title = t('Skip for now: they speak again at the end')
  skip.addEventListener(
    'click',
    safely(() => act('skip'))
  )
  const nextButton = el('button', 'btn btn--sm btn--primary round__next')
  nextButton.type = 'button'
  nextButton.addEventListener(
    'click',
    safely(() => act('next'))
  )
  const controls = el('div', 'round__controls')
  controls.append(pauseButton, skip, nextButton)
  const order = el('ol', 'round-order')
  order.setAttribute('aria-label', t('Order'))
  run.append(speaker, blocker, bar, clockRow, controls, order)

  // Read out when the turn changes, not every second
  const announce = el('p', 'visually-hidden')
  announce.setAttribute('aria-live', 'polite')
  let announced = null

  element.append(head, idle, run, announce)

  function act(action) {
    bus.send('round-act', { roomId, action })
  }

  // A round that can't be drawn leaves the card as it was: the next state draws it again
  function update() {
    try {
      draw()
    } catch (err) {
      report(err)
    }
  }

  function draw() {
    const round = rounds.get(roomId) || null
    const going = !!round && !round.finished
    element.classList.toggle('is-idle', !going)
    element.classList.toggle('is-running', going)
    element.classList.toggle('is-paused', going && round.paused)
    idle.inert = going
    run.inert = !going
    end.disabled = !going
    paintChoice()
    if (!going) {
      eyebrow.textContent = round ? t('ROUND · DONE') : t('ROUND')
      lead.textContent = round
        ? t('Everyone had their turn. Start another round?')
        : t('Everyone speaks in turn, in a random order, and anyone can move it along.')
      start.replaceChildren(
        icon('play'),
        document.createTextNode(round ? t('Start another round') : t('Start a round'))
      )
      setPhase(null)
      if (!round) announced = null
      else if (announced !== 'done') {
        announced = 'done'
        announce.textContent = t('The round is over')
      }
      return
    }
    const total = round.order.length
    eyebrow.textContent = t('ROUND · {current} OF {total}', {
      current: Math.min(round.turn + 1, total),
      total
    })
    const person = personOf(ctx.who, round.current)
    const label = nameOf(person)
    if (speakerKey !== round.current) {
      speakerKey = round.current
      face.replaceChildren(faceOf(person, label, 40))
    }
    name.textContent = person.me ? t('{name} (you)', { name: label }) : label
    sub.textContent = '#' + textOf(person.tag, 20)
    const words = blockerOf(roomId, ctx.meeting, round.current)
    blockerText.textContent = words || ''
    blocker.classList.toggle('has-text', !!words)
    blocker.title = words || ''
    const last = round.turn === total - 1
    nextButton.replaceChildren(
      icon(last ? 'check' : 'chevronRight'),
      document.createTextNode(last ? t('Finish') : t('Next'))
    )
    skip.disabled = last
    pauseButton.replaceChildren(icon(round.paused ? 'play' : 'pause'))
    pauseButton.setAttribute(
      'aria-label',
      round.paused ? t('Resume the timer') : t('Pause the timer')
    )
    pauseButton.title = pauseButton.getAttribute('aria-label')
    pauseButton.setAttribute('aria-pressed', String(round.paused))
    order.replaceChildren(
      ...each(
        round.order,
        (key, i) => {
          const other = personOf(ctx.who, key)
          const li = el('li', 'round-order__item')
          li.classList.toggle('is-done', i < round.turn)
          li.classList.toggle('is-now', i === round.turn)
          const words = nameOf(other)
          li.title = words
          li.setAttribute('aria-label', words + (i < round.turn ? ' · ' + t('spoke') : ''))
          if (i === round.turn) li.setAttribute('aria-current', 'step')
          li.append(faceOf(other, words, 24))
          return li
        },
        () => brokenItem('li', 'round-order__item')
      )
    )
    const now = `${round.gen}:${round.turn}`
    if (announced !== now) {
      announced = now
      announce.textContent = person.me ? t('Your turn') : t("{name}'s turn", { name: label })
    }
    tick()
  }

  function tick() {
    const round = rounds.get(roomId)
    const timer = timerOf(round)
    if (!timer) return
    // Counts down; past the time it counts up from zero, in red (clock never gets a bad number)
    time.textContent =
      timer.phase === 'over'
        ? '+' + clock(numberOf(timer.elapsed - timer.total, 0))
        : clock(Math.max(0, numberOf(timer.left, 0)))
    fill.style.width = Math.min(100, (timer.elapsed / timer.total) * 100) + '%'
    status.textContent = round.paused
      ? t('Paused')
      : timer.phase === 'over'
        ? t("Time's up")
        : timer.phase === 'warn'
          ? t('{seconds} s left', { seconds: Math.ceil(timer.left / 1000) })
          : t('{time} each', { time: timeLabel(round.secs) })
    setPhase(timer.phase)
  }

  function setPhase(phase) {
    for (const name of ['ok', 'warn', 'over']) {
      element.classList.toggle('is-' + name, phase === name)
    }
  }

  return { element, update, tick, ctx }
}

function timeLabel(secs) {
  secs = numberOf(secs, 60)
  return secs === 90 ? '1:30' : t('{minutes} min', { minutes: secs / 60 })
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
