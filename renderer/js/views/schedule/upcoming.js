// Upcoming, in the main pane: what's on now with a big Join, then today, tomorrow, this week and later, across every room, each with your answer; beside them a month to look around in, its days marked where something is, a day to pick. Times are yours; a meeting set in another zone says so. Empty, it offers to schedule one.
import * as router from '../../router.js'
import { icon } from '../../ui/icons.js'
import { attempt, each, listOf, numberOf, report, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { h } from '../chat/dom.js'
import { openEditor, lengthName } from './editor.js'
import {
  openDetail,
  rsvp,
  calendarMenu,
  manageMenu,
  saneItem,
  saneItems,
  meetingFor,
  faceOf
} from './detail.js'
import {
  DAY,
  upcomingItems,
  isLoaded,
  onChange,
  fetchRange,
  refresh,
  startOfDay,
  timeRange,
  dayName,
  relative,
  zoneNote,
  roomName,
  repeats,
  joinable,
  isOn,
  join,
  answersOf,
  myZone,
  cityOf,
  listedRooms
} from './state.js'
import { lookOf } from '../../ui/avatar.js'
import { t, lang, capital, liveWords, onLanguage, keepTexts } from '../../i18n.js'
import { joinLabel } from '../call/asks.js' // Ask to join
import { waitingSection } from './proposal.js' // find a time
import { onBallots } from '../../ballots.js'

const monthTitle = liveWords(
  () => new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' })
)
const WEEK_LETTERS = liveWords(() => [
  t('M|Monday'),
  t('T|Tuesday'),
  t('W|Wednesday'),
  t('T|Thursday'),
  t('F|Friday'),
  t('S|Saturday'),
  t('S|Sunday')
])

let root = null
let month = null // the month on the calendar: its first day, local midnight
let picked = null // the day picked on the calendar (local midnight), or null for Upcoming
let monthItems = null // that month's occurrences, when it's beyond the list
let monthKey = ''
let waitingSince = null // since when the list has been asked for and not come
const LATE = 25 * 1000 // after this long the list says the worker didn't answer

export function mountUpcoming(element) {
  root = element
  root.classList.add('upcoming')
  onChange(
    safely(() => {
      if (router.currentPane() === 'upcoming') render()
    })
  )
  // the proposals waiting for a time, of every room
  onBallots(
    safely(({ kind }) => {
      if (kind === 'proposals' && router.currentPane() === 'upcoming') render()
    })
  )
  router.onPane(
    safely((name) => {
      if (name === 'upcoming') render()
    })
  )
  // a new language, in place (the meetings' own titles are what people wrote)
  onLanguage(
    safely(() => {
      if (router.currentPane() === 'upcoming') render()
    })
  )
  keepTexts(() =>
    listOf(upcomingItems())
      .map((item) => item?.title)
      .filter((title) => typeof title === 'string')
  )
  // The minute hand: Join turns on, "in 5 min" counts down
  setInterval(
    safely(() => {
      if (router.currentPane() === 'upcoming' && router.currentView() === 'main') render()
    }),
    20 * 1000
  )
}

export function showUpcoming({ date = null } = {}) {
  if (date && Number.isFinite(startOfDay(date))) picked = startOfDay(date)
  router.setPane('upcoming')
  render()
}

function render() {
  // A meeting that can't be drawn is a line saying so; anything else that throws is reported
  // once, the screen keeps what it had (or says a part couldn't be shown) and the next change
  // draws again
  try {
    draw()
  } catch (err) {
    report(err)
    attempt(() => {
      if (root && !root.firstChild) root.replaceChildren(brokenItem('div', 'upcoming-empty'))
    })
  }
}

function draw() {
  if (!root) return
  const now = Date.now()
  if (!month) month = firstOfMonth(now)
  const items = saneItems()
  // an occurrence that isn't one is left out of its day; one line says so
  const unreadable = numberOf(upcomingCount() - items.length, 0)

  const schedule = h(
    'button',
    { type: 'button', class: 'btn btn--primary upcoming__new' },
    icon('calendarPlus'),
    t('Schedule a meeting')
  )
  schedule.addEventListener(
    'click',
    safely(() => openEditor({ date: picked ? isoDate(picked) : null }))
  )
  schedule.disabled = listedRooms().length === 0
  if (schedule.disabled) schedule.title = t('Create or join a room first')
  const header = h(
    'header',
    { class: 'upcoming__header' },
    h(
      'div',
      { class: 'upcoming__title' },
      h('span', { class: 'upcoming__eyebrow mono' }, t('UPCOMING')),
      h('h1', {}, picked ? dayName(picked, { long: true }) : t('Your meetings')),
      h(
        'p',
        { class: 'upcoming__sub' },
        icon('globe'),
        t('Across your rooms · times in {city}', { city: cityOf(myZone()) })
      )
    ),
    schedule
  )

  const main = h('div', { class: 'upcoming__list' })
  if (!isLoaded()) {
    if (waitingSince === null) {
      waitingSince = Date.now()
      setTimeout(safely(render), LATE + 50)
    }
    if (Date.now() - waitingSince >= LATE) main.append(late())
    else main.append(h('p', { class: 'upcoming__loading' }, t('Looking at your rooms…')))
  } else if (picked) {
    waitingSince = null
    const day = dayItems(picked)
    const back = h(
      'button',
      { type: 'button', class: 'btn btn--quiet upcoming__back' },
      icon('chevronLeft'),
      t('All upcoming')
    )
    back.addEventListener(
      'click',
      safely(() => {
        picked = null
        render()
      })
    )
    main.append(back)
    if (day === null) main.append(h('p', { class: 'upcoming__loading' }, t('Looking…')))
    else if (day.length === 0) main.append(emptyDay(picked))
    else main.append(group(dayName(picked, { long: true }), day, now))
  } else {
    waitingSince = null
    const live = items.filter((item) => !item.cancelled && (isOn(item, now) || joinable(item, now)))
    const later = items.filter((item) => !live.includes(item) && (item.end > now || item.callId))
    // proposals waiting for a time first: they have no date yet (and never a calendar day)
    const waiting = attempt(waitingSection, null)
    if (waiting) main.append(waiting)
    if (live.length === 0 && later.length === 0) {
      if (!waiting) main.append(emptyState())
    } else {
      main.append(
        ...each(
          live,
          (item) => hero(item, now),
          () => brokenItem('div', 'upcoming-hero')
        )
      )
      for (const [title, list] of sections(later, now)) main.append(group(title, list, now))
    }
  }
  if (unreadable > 0) {
    main.append(h('ol', { class: 'upcoming__rows' }, brokenItem('li', 'upcoming-row')))
  }

  const side = h('aside', { class: 'upcoming__side' }, calendar(now), legend(now))
  root.replaceChildren(header, h('div', { class: 'upcoming__body' }, main, side))
}

// How many occurrences the worker listed, readable or not
function upcomingCount() {
  return listOf(upcomingItems()).length
}

// The list did not come in time: a line and a way to ask again
function late() {
  const again = h('button', { type: 'button', class: 'btn btn--sm' }, t('Try again'))
  again.addEventListener(
    'click',
    safely(() => {
      waitingSince = null
      refresh()
      render()
    })
  )
  return h(
    'div',
    { class: 'upcoming__loading', role: 'alert' },
    h('p', {}, t('Something went wrong. Try again.')),
    again
  )
}

// Today, Tomorrow, This week, Next week, Later
function sections(list, now) {
  const today = startOfDay(now)
  const weekEnd = today + (7 - ((new Date(today).getDay() + 6) % 7)) * DAY // next Monday
  const groups = new Map()
  for (const item of list) {
    const day = startOfDay(item.start)
    const title =
      day <= today
        ? t('Today')
        : day === today + DAY
          ? t('Tomorrow')
          : day < weekEnd
            ? t('This week')
            : day < weekEnd + 7 * DAY
              ? t('Next week')
              : t('Later')
    if (!groups.has(title)) groups.set(title, [])
    groups.get(title).push(item)
  }
  return groups
}

function group(title, list, now) {
  return h(
    'section',
    { class: 'upcoming__group' },
    h(
      'h2',
      { class: 'upcoming__group-title' },
      title,
      h('span', { class: 'mono' }, String(list.length))
    ),
    h(
      'ol',
      { class: 'upcoming__rows' },
      ...each(
        list,
        (item) => row(item, now),
        () => brokenItem('li', 'upcoming-row')
      )
    )
  )
}

// On now (or about to be): the big card, with Join
function hero(item, now) {
  const on = isOn(item, now)
  const span = item.end - item.start
  const progress = on && span > 0 ? Math.min(1, Math.max(0, (now - item.start) / span)) : 0
  const going = answersOf(item).yes
  const card = h('article', {
    class: 'upcoming-hero' + (on ? ' is-on' : ''),
    dataset: { look: String(lookOf(roomName(item.roomId))) }
  })
  // Ask to join while the room's switch holds you; none in the minute after a denial
  const word = joinLabel(item.roomId, on ? t('Join now') : t('Join'))
  const go = h(
    'button',
    { type: 'button', class: 'btn btn--lg btn--join upcoming-hero__join', hidden: word === null },
    icon('phone'),
    word ?? ''
  )
  go.addEventListener(
    'click',
    safely(() => join(item))
  )
  const faces = h('div', { class: 'upcoming-hero__faces' })
  faces.append(...each(going.slice(0, 5), (key) => faceOf(item.roomId, key, 30)))
  if (going.length) {
    faces.append(
      h('span', {}, going.length === 1 ? t('1 going') : t('{count} going', { count: going.length }))
    )
  }
  const agenda = item.agenda.slice(0, 4)
  card.append(
    h(
      'div',
      { class: 'upcoming-hero__top' },
      h(
        'span',
        { class: 'upcoming-hero__live' },
        h('i'),
        // "on" is the schedule's: it is a call only once someone is in it (item.callId)
        on
          ? item.callId
            ? now >= item.end
              ? t('Call still going')
              : t('On now')
            : t('Scheduled now · nobody’s in the call yet')
          : t('Starts {when}', { when: relative(item, now) })
      ),
      h('span', { class: 'upcoming-hero__room' }, roomName(item.roomId))
    ),
    h('h2', { class: 'upcoming-hero__title' }, item.title),
    h(
      'p',
      { class: 'upcoming-hero__when mono' },
      timeRange(item) + ' · ' + lengthName(item.minutes)
    ),
    // the bar is the clock against the plan, so only while a call of it goes on
    on && item.callId
      ? h(
          'div',
          { class: 'upcoming-hero__bar' },
          h('i', { style: { width: progress * 100 + '%' } })
        )
      : '',
    agenda.length
      ? h(
          'ol',
          { class: 'upcoming-hero__agenda' },
          ...each(
            agenda,
            (entry) =>
              h(
                'li',
                {},
                h('span', { class: 'upcoming-hero__item' }, entry.title),
                entry.minutes
                  ? h('span', { class: 'mono' }, t('{count} min', { count: entry.minutes }))
                  : null
              ),
            () => brokenItem('li')
          )
        )
      : '',
    h('div', { class: 'upcoming-hero__foot' }, faces, go)
  )
  card.addEventListener(
    'click',
    safely((event) => {
      if (event.target.closest('button')) return
      openDetail(item)
    })
  )
  return card
}

function row(item, now) {
  const meeting = meetingFor(item.roomId, item.meetingId)
  const look = lookOf(roomName(item.roomId))
  const note = zoneNote(item)
  const answers = answersOf(item)
  const element = h('li', {
    class:
      'upcoming-row' + (item.cancelled ? ' is-cancelled' : '') + (isOn(item, now) ? ' is-on' : ''),
    dataset: { look: String(look) }
  })
  const open = h(
    'button',
    {
      type: 'button',
      class: 'upcoming-row__open',
      'aria-label': item.title + ', ' + dayName(item.start) + ' ' + timeRange(item)
    },
    h(
      'span',
      { class: 'upcoming-row__time mono' },
      h('strong', {}, timeRange(item).split(' – ')[0]),
      h('span', {}, lengthName(item.minutes))
    ),
    h('span', { class: 'upcoming-row__bar', 'aria-hidden': 'true' }),
    h(
      'span',
      { class: 'upcoming-row__text' },
      h(
        'span',
        { class: 'upcoming-row__title' },
        h('span', { class: 'upcoming-row__name' }, item.title),
        meeting && repeats(meeting)
          ? h('span', { class: 'upcoming-row__repeat', title: t('Repeats') }, icon('repeat'))
          : null,
        item.cancelled ? h('span', { class: 'chip upcoming-row__pill' }, t('Cancelled')) : null,
        item.changed && !item.cancelled
          ? h('span', { class: 'chip chip--accent upcoming-row__pill' }, t('Moved'))
          : null
      ),
      h(
        'span',
        { class: 'upcoming-row__meta' },
        h('span', { class: 'upcoming-row__room' }, roomName(item.roomId)),
        ' · ' + relative(item, now),
        note ? ' · ' + note : '',
        item.agenda.length
          ? ' · ' +
              (item.agenda.length === 1
                ? t('1 item')
                : t('{count} items', { count: item.agenda.length }))
          : ''
      )
    )
  )
  open.addEventListener(
    'click',
    safely(() => openDetail(item))
  )
  const faces = h('span', { class: 'upcoming-row__faces' })
  faces.append(...each(answers.yes.slice(0, 3), (key) => faceOf(item.roomId, key, 24)))
  const actions = h('span', { class: 'actions upcoming-row__actions' }, faces)
  if (!item.cancelled) {
    if (joinable(item, now)) {
      // Ask to join while the room's switch holds you; none in the minute after a denial
      const word = joinLabel(item.roomId, t('Join'))
      const go = h(
        'button',
        { type: 'button', class: 'btn btn--sm btn--join upcoming-row__join' },
        word ?? ''
      )
      go.addEventListener(
        'click',
        safely(() => join(item))
      )
      if (word !== null) actions.append(go)
    } else {
      actions.append(rsvp(item, { compact: true }))
    }
  }
  const more = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--quiet upcoming-row__more',
      'aria-label': t('More'),
      title: t('More'),
      'aria-haspopup': 'menu'
    },
    icon('more')
  )
  // One More: the details, the calendar file, and for the organizer Edit and Cancel
  more.addEventListener(
    'click',
    safely(() => {
      if (meeting?.canEdit) manageMenu(more, item)
      else calendarMenu(more, item, meeting)
    })
  )
  actions.append(more)
  element.append(open, actions)
  return element
}

function emptyState() {
  const button = h(
    'button',
    { type: 'button', class: 'btn btn--primary' },
    icon('calendarPlus'),
    t('Schedule a meeting')
  )
  button.addEventListener(
    'click',
    safely(() => openEditor({}))
  )
  button.disabled = listedRooms().length === 0
  return h(
    'div',
    { class: 'upcoming-empty' },
    h('span', { class: 'upcoming-empty__mark', 'aria-hidden': 'true' }, icon('calendar')),
    h('h2', {}, t('Nothing scheduled')),
    h(
      'p',
      {},
      listedRooms().length === 0
        ? t('Meetings live in rooms. Create or join a room, then schedule one there.')
        : t(
            'Schedule a standup, a 1:1 or an interview with an agenda. Everyone in the room sees it, answers, and gets a reminder.'
          )
    ),
    button
  )
}

function emptyDay(day) {
  const button = h(
    'button',
    { type: 'button', class: 'btn' },
    icon('plus'),
    t('Schedule on this day')
  )
  button.addEventListener(
    'click',
    safely(() => openEditor({ date: isoDate(day) }))
  )
  button.disabled = listedRooms().length === 0
  return h(
    'div',
    { class: 'upcoming-empty upcoming-empty--day' },
    h('p', {}, t('Nothing on this day.')),
    button
  )
}

function calendar(now) {
  const start = month
  const items = itemsOfMonth(start)
  const busy = new Map() // local midnight -> count
  for (const item of items || []) {
    if (item.cancelled) continue
    const day = startOfDay(item.start)
    busy.set(day, (busy.get(day) || 0) + 1)
  }
  const prev = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--quiet mini-cal__nav',
      'aria-label': t('Previous month'),
      title: t('Previous month')
    },
    icon('chevronLeft')
  )
  const next = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--quiet mini-cal__nav',
      'aria-label': t('Next month'),
      title: t('Next month')
    },
    icon('chevronRight')
  )
  prev.addEventListener(
    'click',
    safely(() => shiftMonth(-1))
  )
  next.addEventListener(
    'click',
    safely(() => shiftMonth(1))
  )
  const grid = h('div', {
    class: 'mini-cal__grid',
    role: 'grid',
    'aria-label': capital(monthTitle.format(start))
  })
  for (const letter of WEEK_LETTERS) {
    grid.append(h('span', { class: 'mini-cal__dow', 'aria-hidden': 'true' }, letter))
  }
  const first = new Date(start)
  const lead = (first.getDay() + 6) % 7 // weeks start on Monday
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  for (let i = 0; i < lead; i++) grid.append(h('span', { class: 'mini-cal__blank' }))
  const today = startOfDay(now)
  for (let d = 1; d <= days; d++) {
    const day = new Date(first.getFullYear(), first.getMonth(), d).getTime()
    const count = busy.get(day) || 0
    const button = h(
      'button',
      {
        type: 'button',
        class:
          'mini-cal__day' +
          (day === today ? ' is-today' : '') +
          (day === picked ? ' is-picked' : '') +
          (day < today ? ' is-past' : ''),
        'aria-label':
          dayName(day, { long: true }) +
          (count ? ', ' + (count === 1 ? t('1 meeting') : t('{count} meetings', { count })) : ''),
        'aria-pressed': String(day === picked)
      },
      String(d),
      count ? h('i', { class: 'mini-cal__dot' + (count > 1 ? ' is-many' : '') }) : null
    )
    button.addEventListener(
      'click',
      safely(() => {
        picked = picked === day ? null : day
        render()
      })
    )
    grid.append(button)
  }
  const todayButton = h(
    'button',
    { type: 'button', class: 'btn btn--sm btn--quiet mini-cal__today' },
    t('Today')
  )
  todayButton.addEventListener(
    'click',
    safely(() => {
      month = firstOfMonth(now)
      picked = null
      render()
    })
  )
  return h(
    'section',
    { class: 'mini-cal' },
    h(
      'header',
      { class: 'mini-cal__head' },
      h('h2', {}, capital(monthTitle.format(start))),
      todayButton,
      prev,
      next
    ),
    grid
  )
}

// What the rest of the week looks like, in numbers
function legend(now) {
  const items = saneItems().filter(
    (item) => !item.cancelled && item.end > now && item.start < now + 7 * DAY
  )
  const going = items.filter((item) => item.answer === 'yes').length
  const open = items.filter((item) => item.answer === null).length
  return h(
    'section',
    { class: 'upcoming-week' },
    h('h2', {}, t('Next 7 days')),
    h(
      'dl',
      {},
      h('dt', {}, t('Meetings')),
      h('dd', { class: 'mono' }, String(items.length)),
      h('dt', {}, t('Going|stat')),
      h('dd', { class: 'mono' }, String(going)),
      h('dt', {}, t('Not answered')),
      h('dd', { class: 'mono' }, String(open)),
      h('dt', {}, t('In meetings')),
      h(
        'dd',
        { class: 'mono' },
        lengthName(items.reduce((sum, item) => sum + item.minutes, 0) || 0)
      )
    )
  )
}

function shiftMonth(step) {
  const date = new Date(month)
  month = new Date(date.getFullYear(), date.getMonth() + step, 1).getTime()
  render()
}

// The month's occurrences: from the list while it reaches, else asked for once
function itemsOfMonth(start) {
  const date = new Date(start)
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime()
  const items = saneItems()
  const listFrom = startOfDay(Date.now())
  const listTo = listFrom + 42 * DAY
  if (start >= listFrom && end <= listTo) {
    return items.filter((item) => item.start >= start && item.start < end)
  }
  const key = start + ':' + items.length
  if (monthKey !== key) {
    monthKey = key
    monthItems = null
    fetchRange(start, end)
      .catch(() => []) // no answer: the month shows empty, not "Looking…" for ever
      .then(
        safely((list) => {
          if (monthKey !== key) return
          monthItems = each(list, saneItem)
          if (router.currentPane() === 'upcoming') render()
        })
      )
  }
  return monthItems
}

function dayItems(day) {
  const end = day + DAY
  const ofMonth = itemsOfMonth(firstOfMonth(day))
  const source = ofMonth || saneItems()
  if (!ofMonth && (day < startOfDay(Date.now()) || day > startOfDay(Date.now()) + 41 * DAY)) {
    return null
  }
  return source.filter((item) => item.start < end && item.end > day)
}

function firstOfMonth(at) {
  const date = new Date(at)
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime()
}

function isoDate(at) {
  const date = new Date(at)
  const pad = (n) => String(n).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
}
