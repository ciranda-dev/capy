// Breakout rooms, in the call's Agenda tab under the round: anyone in the call splits it into small
// groups for a few minutes, by the number of groups or by their size, and the timer brings everyone
// back at once. Nobody hosts it and nobody picks who goes where: the worker draws the groups from a
// seed every device shares (workers/lib/breakout.js) and sends the break here as `breakout`
// messages; this file draws the card, the bar over the stage and the badge on every tile. Anyone
// moves to another group, ends the break for everyone or sends a line to every group. The card is
// made once and updated in place: its two bodies share one grid cell and the group list has a box
// of its own, so nothing moves when a break starts, a person moves or the timer turns amber in the
// last minute.
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { clock } from './insights.js'
import { toast } from '../../ui/toast.js'
import { brokenItem } from '../../ui/broken.js'
import { t } from '../../i18n.js'
import { attempt, each, listOf, numberOf, report, safely, textOf } from '../../safe.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'

const TIMES = [120, 300, 600, 900] // seconds, as workers/lib/breakout.js offers them
const LINE_FOR = 15000 // ms a line to every group stays over the stage
const BACK_FOR = 6000 // ms "Everyone is back" stays once a break ends
const MAX_LINE = TEXT.breakoutLine.max // the worker's (limits.js)
const MAX_GROUPS = 64 // the worker splits into 8 at most
const MAX_PEOPLE = 200
const MAX_SECS = 86400

const breaks = new Map() // room id -> the break as the worker sent it, with `since`
const lines = new Map() // room id -> { from, text, at }: the latest line to every group
const backAt = new Map() // room id -> when its break ended, for "Everyone is back"
const counts = new Map() // room id -> people in its call
const cards = new Map() // room id -> its card: { element, update(), tick(), ctx }
const listeners = new Set()
let choice = { mode: 'count', n: 2, secs: 300 } // what the next break starts with
let live = null // a polite live region for what happens to everyone

// The break as the worker sent it, in a shape that can be drawn whatever a peer's app put in it
// (it comes from the people in the call): groups are lists of keys, the numbers are finite and
// `mine` is one of the groups. null when it isn't a break at all
function cleanBreakout(raw) {
  if (!raw || typeof raw !== 'object') return null
  const ended = raw.ended === true
  const groups = ended
    ? []
    : listOf(raw.groups)
        .slice(0, MAX_GROUPS)
        .map((keys) =>
          listOf(keys)
            .filter((key) => typeof key === 'string')
            .slice(0, MAX_PEOPLE)
        )
  const secs = Math.min(MAX_SECS, Math.max(1, numberOf(raw.secs, 300)))
  const mine = numberOf(raw.mine, 0)
  return {
    ...raw,
    seed: typeof raw.seed === 'number' ? String(raw.seed) : textOf(raw.seed, 200),
    ended,
    groups,
    count: ended
      ? 0
      : Math.min(MAX_GROUPS, Math.max(0, Math.floor(numberOf(raw.count, groups.length)))),
    mine: ended ? null : Math.min(Math.max(0, groups.length - 1), Math.max(0, Math.floor(mine))),
    secs,
    elapsed: Math.max(0, numberOf(raw.elapsed, 0)),
    warnMs: Math.max(0, numberOf(raw.warnMs, 60000))
  }
}

bus.on(
  'breakout',
  safely(({ roomId, breakout: sent }) => {
    const breakout = attempt(() => cleanBreakout(sent), null)
    const before = breaks.get(roomId) || null
    if (breakout) breaks.set(roomId, { ...breakout, since: Date.now() - breakout.elapsed })
    else breaks.delete(roomId)
    const was = !!before && !before.ended
    const now = !!breakout && !breakout.ended
    if (was && !now && breakout) {
      backAt.set(roomId, Date.now())
      say(t('The break is over: everyone is back'))
    }
    if (now && (!was || before.seed !== breakout.seed)) {
      backAt.delete(roomId)
      lines.delete(roomId)
      say(t('Break: you are in group {n}', { n: breakout.mine + 1 }))
    } else if (now && was && before.mine !== breakout.mine) {
      say(t('You moved to group {n}', { n: breakout.mine + 1 }))
    }
    attempt(() => cards.get(roomId)?.update())
    for (const fn of listeners) attempt(() => fn(roomId))
  })
)

// The worker refused a split, a move, an end or a line: it says why
bus.on(
  'error',
  safely(({ request, message }) => {
    if (typeof request === 'string' && request.startsWith('breakout-') && message) {
      toast(t(textOf(message, 300)))
    }
  })
)

// A line someone sent to every group
bus.on(
  'breakout-line',
  safely(({ roomId, from, text: sent }) => {
    const text = textOf(sent, MAX_LINE * 2)
    if (!text) return
    const line = { from: textOf(from, 200), text }
    lines.set(roomId, { ...line, at: Date.now() })
    for (const fn of listeners) attempt(() => fn(roomId, line))
  })
)

bus.on(
  'call',
  safely(({ roomId, people = [] }) => {
    const size = listOf(people).length
    if (counts.get(roomId) === size) return
    counts.set(roomId, size)
    attempt(() => cards.get(roomId)?.update())
  })
)

// fn(roomId, line?) after the break of a room changed, or a line came
export function onBreakout(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// The break on in a room's call, or null when there is none
export function breakoutOf(roomId) {
  const breakout = breaks.get(roomId)
  return breakout && !breakout.ended ? breakout : null
}

// How the break's timer stands: { left, phase: 'ok' | 'warn' } or null
export function timerOf(breakout, now = Date.now()) {
  if (!breakout || breakout.ended) return null
  const left = Math.max(
    0,
    numberOf(breakout.secs, 0) * 1000 - (now - numberOf(breakout.since, now))
  )
  return { left, phase: left <= numberOf(breakout.warnMs, 0) ? 'warn' : 'ok' }
}

// How a split of `people` by `mode` and `n` comes out: { count, small, big }, count < 2 when it
// can't be done
export function splitOf(mode, n, people) {
  n = Math.max(1, numberOf(n, 2))
  people = Math.max(0, numberOf(people, 0))
  const count = mode === 'count' ? Math.min(n, people) : Math.max(1, Math.floor(people / n))
  return {
    count,
    small: Math.floor(people / Math.max(1, count)),
    big: Math.ceil(people / Math.max(1, count))
  }
}

// A group's name, as everyone sees it
export function groupName(group) {
  return t('Group {n}', { n: numberOf(group, 0) + 1 })
}

// The badge every tile wears while a break is on: the group's colour and its name
export function groupBadge(group) {
  group = numberOf(group, 0)
  const badge = el('span', 'breakout-badge')
  badge.dataset.group = String(group)
  badge.append(el('i', 'breakout-dot'), document.createTextNode(groupName(group)))
  return badge
}

// The pill in the call's header while a break is on (and a moment after it ends): your group,
// the time left and a way to the groups. It sits between the room's name and the panel's buttons,
// so a break starting moves nothing on the stage
export function breakoutBar(roomId, { onGroups }) {
  try {
    return drawBar(roomId, { onGroups })
  } catch (err) {
    // no bar rather than a header that can't draw: the next frame tries again
    report(err)
    return null
  }
}

function drawBar(roomId, { onGroups }) {
  const breakout = breakoutOf(roomId)
  const ended = backAt.get(roomId)
  if (!breakout && !(ended && Date.now() - ended < BACK_FOR)) return null
  const box = el('div', 'breakout-bar')
  // a status chip of the standard: the accent's while it runs, the ok's once everyone is back;
  // Groups a small button beside it
  const pill = el('div', 'chip breakout-bar__pill' + (breakout ? ' chip--accent' : ' chip--ok'))
  if (breakout) {
    pill.dataset.group = String(breakout.mine)
    const time = el('span', 'breakout-bar__time mono')
    time.setAttribute('role', 'timer')
    pill.append(
      el('i', 'breakout-dot'),
      el(
        'span',
        'breakout-bar__name',
        t('Group {n} of {count}', { n: breakout.mine + 1, count: breakout.count })
      ),
      time
    )
    const groups = el('button', 'btn btn--sm breakout-bar__groups', t('Groups'))
    groups.type = 'button'
    groups.addEventListener(
      'click',
      safely(() => onGroups())
    )
    box.append(pill, groups)
  } else {
    pill.classList.add('is-back')
    pill.append(icon('users'), el('span', 'breakout-bar__name', t('Everyone is back')))
    box.append(pill)
  }
  if (breakout) paintBar(box, breakout)
  return box
}

// The latest line to every group, over the top of the stage for a few seconds (it floats, like the
// note on a poor connection, so it pushes nothing), with an × on hover that takes it off this stage
// at once. who(key) → { name, tag, me }
export function breakoutLine(roomId, { who }) {
  const line = lines.get(roomId)
  if (!breakoutOf(roomId) || !lineShows(line)) return null
  try {
    const person = personOf(who, line.from)
    const said = el('p', 'breakout-line')
    said.setAttribute('role', 'status')
    said.append(
      el('span', 'breakout-bar__line-label mono', t('TO EVERY GROUP')),
      el('b', 'breakout-bar__line-who', person.me ? t('You') : nameOf(person)),
      el('span', 'breakout-bar__line-text', line.text)
    )
    const close = el('button', 'btn btn--sm btn--icon btn--quiet breakout-line__close')
    close.type = 'button'
    close.setAttribute('aria-label', t('Dismiss'))
    close.title = t('Dismiss')
    close.append(icon('x'))
    close.addEventListener(
      'click',
      safely(() => {
        line.dismissed = true
        said.parentElement?.classList.remove('has-line')
        said.remove()
      })
    )
    said.append(close)
    return said
  } catch (err) {
    report(err)
    return null
  }
}

// Who `key` is, always something that can be named: a lookup that fails gives a nameless face
function personOf(who, key) {
  const person = attempt(() => who(key), null)
  if (person && typeof person === 'object') return person
  return { name: '', tag: textOf(key, 8), me: false }
}

function nameOf(person) {
  return textOf(person.name, 120) || '#' + textOf(person.tag, 20)
}

function lineShows(line) {
  return !!line && !line.dismissed && Date.now() - line.at < LINE_FOR
}

// The seconds ticking: the card and the bar over the stage
export function tickBreakout(roomId) {
  attempt(() => cards.get(roomId)?.tick())
  attempt(() => {
    const box = document.querySelector('.breakout-bar')
    const breakout = breakoutOf(roomId)
    if (box && breakout) paintBar(box, breakout)
  })
}

// What the bar shows besides the time: a line to every group, "Everyone is back"
export function barState(roomId) {
  const line = lines.get(roomId)
  const ended = backAt.get(roomId)
  return `${lineShows(line)}:${!!ended && Date.now() - ended < BACK_FOR}`
}

function paintBar(box, breakout) {
  const timer = timerOf(breakout)
  const time = box.querySelector('.breakout-bar__time')
  if (!timer || !time) return
  time.textContent = clock(timer.left)
  box.classList.toggle('is-warn', timer.phase === 'warn')
}

// The call is over: the card and the break go
export function dropBreakout(roomId) {
  cards.delete(roomId)
  breaks.delete(roomId)
  lines.delete(roomId)
  backAt.delete(roomId)
}

// The card for a room's call, to put in the Agenda tab. The same element every time, so its
// buttons and its line keep their focus. who(key) → { name, tag, look, photo, me }
export function breakoutCard({ roomId, who }) {
  try {
    let card = cards.get(roomId)
    if (!card) {
      card = build(roomId)
      cards.set(roomId, card)
    }
    card.ctx.who = who
    card.update()
    return card.element
  } catch (err) {
    // the tab keeps its other parts: this one says it couldn't be shown, and is built again
    report(err)
    cards.delete(roomId)
    return brokenItem('section', 'breakout')
  }
}

function build(roomId) {
  const ctx = { who: null }
  const element = el('section', 'breakout is-idle')
  element.setAttribute('aria-label', t('Breakout rooms'))

  const eyebrow = el('span', 'breakout__eyebrow mono', t('BREAKOUT ROOMS'))
  const end = el('button', 'btn btn--sm btn--quiet breakout__end', t('End for everyone'))
  end.type = 'button'
  end.addEventListener(
    'click',
    safely(() => bus.send('breakout-end', { roomId }))
  )
  const head = el('div', 'breakout__head')
  head.append(eyebrow, end)

  // Before a break: by number or by size, how many, how long, and Split
  const idle = el('div', 'breakout__idle')
  const lead = el(
    'p',
    'breakout__lead',
    t('Small groups for a few minutes, drawn at random. The timer brings everyone back.')
  )
  const modes = radios(
    [
      ['count', t('Groups')],
      ['size', t('Group size')]
    ],
    t('Split by'),
    () => choice.mode,
    (mode) => {
      choice = { ...choice, mode }
      update()
    }
  )
  const stepper = el('div', 'breakout__stepper')
  const less = el('button', 'btn btn--sm btn--icon breakout__step')
  less.type = 'button'
  less.append(el('span', '', '−'))
  less.addEventListener(
    'click',
    safely(() => step(-1))
  )
  const value = el('span', 'breakout__n mono')
  value.setAttribute('aria-live', 'polite')
  const more = el('button', 'btn btn--sm btn--icon breakout__step')
  more.type = 'button'
  more.append(el('span', '', '+'))
  more.addEventListener(
    'click',
    safely(() => step(1))
  )
  const preview = el('span', 'breakout__preview')
  stepper.append(less, value, more, preview)
  const times = radios(
    TIMES.map((secs) => [secs, t('{minutes} min', { minutes: secs / 60 })]),
    t('How long the break lasts'),
    () => choice.secs,
    (secs) => {
      choice = { ...choice, secs }
      update()
    }
  )
  const start = el('button', 'btn btn--primary breakout__start')
  start.type = 'button'
  start.append(icon('users'), document.createTextNode(t('Split into groups')))
  start.addEventListener(
    'click',
    safely(() => bus.send('breakout-start', { roomId, ...choice }))
  )
  idle.append(lead, modes.element, stepper, times.element, start)

  function step(by) {
    choice = { ...choice, n: Math.min(8, Math.max(2, choice.n + by)) }
    update()
  }

  // While it goes: the time left, the groups and who is in each, and a line to every group
  const run = el('div', 'breakout__run')
  const time = el('span', 'breakout__time-left mono')
  time.setAttribute('role', 'timer')
  const status = el('span', 'breakout__status')
  const clockRow = el('div', 'breakout__clock')
  clockRow.append(time, status)
  const bar = el('span', 'breakout__bar')
  const fill = el('i')
  bar.append(fill)
  const list = el('ol', 'breakout-groups')
  list.setAttribute('aria-label', t('Groups'))
  const form = el('form', 'breakout__line')
  const label = el('label', 'visually-hidden', t('A line to every group'))
  const input = el('input', 'input input--sm breakout__line-input')
  input.id = 'breakout-line-' + roomId.slice(0, 12)
  label.htmlFor = input.id
  input.placeholder = t('A line to every group')
  input.autocomplete = 'off'
  // a line is 200 at most, said near it and past it under the field
  const limit = el('span', 'breakout__limit')
  const held = limitField(input, TEXT.breakoutLine, limit)
  const send = el('button', 'btn btn--sm btn--primary breakout__send', t('Send'))
  send.type = 'submit'
  form.append(label, input, send)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    safely(() => {
      const text = input.value.replace(/\s+/g, ' ').trim()
      if (!text || !held.ok()) return
      bus.send('breakout-line', { roomId, text })
      input.value = ''
      held.paint()
    })()
  })
  run.append(clockRow, bar, list, form, limit)

  element.append(head, idle, run)

  let moving = false
  // A break that can't be drawn leaves the card as it was: the next state draws it again
  function update() {
    try {
      draw()
    } catch (err) {
      report(err)
    }
  }

  function draw() {
    const breakout = breakoutOf(roomId)
    const going = !!breakout
    element.classList.toggle('is-idle', !going)
    element.classList.toggle('is-running', going)
    idle.inert = going
    run.inert = !going
    end.disabled = !going
    modes.paint()
    times.paint()
    if (!going) {
      eyebrow.textContent = t('BREAKOUT ROOMS')
      const people = counts.get(roomId) || 0
      const split = splitOf(choice.mode, choice.n, people)
      value.textContent = String(choice.n)
      less.disabled = choice.n <= 2
      more.disabled = choice.n >= 8
      const words = choice.mode === 'count' ? t('groups') : t('people each')
      less.setAttribute(
        'aria-label',
        choice.mode === 'count' ? t('Fewer groups') : t('Fewer people per group')
      )
      more.setAttribute(
        'aria-label',
        choice.mode === 'count' ? t('More groups') : t('More people per group')
      )
      value.setAttribute('aria-label', choice.n + ' ' + words)
      preview.textContent =
        split.count < 2
          ? t('Not enough people in the call for that')
          : split.small === split.big
            ? t('{count} groups of {size}', { count: split.count, size: split.small })
            : t('{count} groups of {small} to {big}', {
                count: split.count,
                small: split.small,
                big: split.big
              })
      start.disabled = split.count < 2
      setPhase(null)
      return
    }
    eyebrow.textContent = t('{count} GROUPS', { count: breakout.count })
    const focused = list.contains(document.activeElement)
    list.replaceChildren(
      ...each(
        breakout.groups,
        (keys, group) => row(breakout, keys, group),
        () => brokenItem('li', 'breakout-group')
      )
    )
    if (moving || focused) list.querySelector('.is-mine')?.focus()
    moving = false
    tick()
  }

  // One group: its colour, its name, who is in it, and Move here (or You're here)
  function row(breakout, keys, group) {
    const mine = group === breakout.mine
    const li = el('li', 'breakout-group' + (mine ? ' is-mine' : ''))
    li.dataset.group = String(group)
    const names = keys.map((key) => {
      const person = personOf(ctx.who, key)
      return person.me ? t('you') : nameOf(person)
    })
    const text = el('span', 'breakout-group__text')
    text.append(
      el('span', 'breakout-group__name', groupName(group)),
      el('span', 'breakout-group__people', names.length ? names.join(', ') : t('Nobody yet'))
    )
    li.append(el('i', 'breakout-dot'), text)
    if (mine) {
      li.setAttribute('aria-current', 'true')
      li.append(el('span', 'breakout-group__here', t('You’re here')))
    } else {
      const move = el('button', 'btn btn--sm breakout-group__move', t('Move here'))
      move.type = 'button'
      move.setAttribute('aria-label', t('Move to {group}', { group: groupName(group) }))
      move.addEventListener(
        'click',
        safely(() => {
          bus.send('breakout-move', { roomId, group })
          moving = true // the list is drawn again: the focus goes to the group you are in now
        })
      )
      li.append(move)
    }
    if (mine) li.tabIndex = -1 // where the focus lands after a move
    return li
  }

  function tick() {
    const breakout = breakoutOf(roomId)
    const timer = timerOf(breakout)
    if (!timer) return
    time.textContent = clock(timer.left)
    fill.style.width = Math.min(100, (1 - timer.left / (breakout.secs * 1000)) * 100) + '%'
    status.textContent =
      timer.phase === 'warn'
        ? t('Less than a minute left')
        : t('left of {time}', { time: t('{minutes} min', { minutes: breakout.secs / 60 }) })
    setPhase(timer.phase)
  }

  function setPhase(phase) {
    for (const name of ['ok', 'warn']) element.classList.toggle('is-' + name, phase === name)
  }

  return { element, update, tick, ctx }
}

// A row of radio buttons with arrow keys: { element, paint() }
function radios(options, label, current, pick) {
  // a choice of two to four, one on: the standard's segmented control
  const element = el('div', 'seg breakout__radios')
  element.setAttribute('role', 'radiogroup')
  element.setAttribute('aria-label', label)
  const buttons = options.map(([value, text]) => {
    const button = el('button', 'seg__item breakout__radio', text)
    button.type = 'button'
    button.setAttribute('role', 'radio')
    button.addEventListener(
      'click',
      safely(() => pick(value))
    )
    element.append(button)
    return [value, button]
  })
  element.addEventListener(
    'keydown',
    safely((event) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(event.key)) return
      event.preventDefault()
      const at = buttons.findIndex(([value]) => value === current())
      const by = /Left|Up/.test(event.key) ? -1 : 1
      const [value, button] = buttons[(at + by + buttons.length) % buttons.length]
      pick(value)
      button.focus()
    })
  )
  function paint() {
    for (const [value, button] of buttons) {
      const on = value === current()
      button.setAttribute('aria-checked', String(on))
      button.tabIndex = on ? 0 : -1
    }
  }
  return { element, paint }
}

// Read out what happens to everyone, once
function say(text) {
  if (!live) {
    live = el('p', 'visually-hidden')
    live.setAttribute('aria-live', 'polite')
    document.body.append(live)
  }
  live.textContent = text
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
