// The room's insights panel, opened from the header like Tasks: the room's meetings, one by one (a
// scheduled meeting's occurrence or an ad-hoc call, each its own), and a repeating meeting over
// time, its latest against the five before it. There is never one number for the whole room, and
// nothing says when anyone was online beyond the meetings they were in. The worker works all of it
// out (series.js) from what each person's own voice detector wrote in the room, so the numbers are
// the same for everybody, with the transcript on or off. "Your speaking" over the meetings is yours
// alone.
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { getMe } from '../../me.js'
import { t, lang } from '../../i18n.js'
import { lookOf } from '../../ui/avatar.js'
import { lengthOf } from '../../ui/duration.js'
import { h, iconButton, personAvatar } from './dom.js'
import { nameOf } from './state.js'
import { each, listOf, numberOf, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

let ui = null
let room = null
const found = new Map() // room id -> the worker's answer: { meetings, series, you }
const LATE = 20000 // ms to wait for the worker's answer before saying so
let waiting = null // the timer of the answer being waited for
let late = null // the id of the room whose answer never came

// What a peer sent as a list of records: the objects in it
const records = (items) => listOf(items).filter((item) => item && typeof item === 'object')
const num = (value) => numberOf(value, 0)

export function mountInsights(element, { close }) {
  const title = h('h2', { class: 'members__title' }, t('Meetings'))
  const count = h('span', { class: 'members__count' })
  const closeButton = iconButton('x', t('Close meetings'))
  const body = h('div', { class: 'ins' })
  element.replaceChildren(
    h('div', { class: 'members__head' }, title, count, closeButton),
    body,
    h(
      'p',
      { class: 'members__note' },
      t(
        'From when each mic picked up sound over its room’s noise, never what was said. Everyone sees the same numbers.'
      )
    )
  )
  closeButton.addEventListener('click', close)
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close()
  })
  ui = { element, count, body }
  bus.on(
    'room-insights',
    safely((message) => {
      const { roomId, meetings, series, you } = message || {}
      found.set(roomId, { meetings: records(meetings), series: records(series), you: records(you) })
      if (late === roomId) late = null
      if (room?.id === roomId) draw()
    })
  )
}

// The panel is on screen for a room: ask again for what the worker has
export function showInsights(next) {
  try {
    room = next
    draw()
    if (room && !room.secure) {
      late = null
      bus.send('get-insights', { roomId: room.id })
      // a worker that never answers leaves "Reading…" for ever: say so, with a way to ask again
      const roomId = room.id
      clearTimeout(waiting)
      waiting = setTimeout(
        safely(() => {
          if (found.has(roomId) || room?.id !== roomId) return
          late = roomId
          draw()
        }),
        LATE
      )
    }
  } catch (err) {
    report(err)
  }
}

export function renderInsights(next) {
  try {
    room = next
    draw()
  } catch (err) {
    report(err)
  }
}

export function forgetInsights(roomId) {
  found.delete(roomId)
}

export function resetInsights() {
  found.clear()
}

// A throw outside the rows keeps what the panel had (a line when it had none)
function draw() {
  try {
    drawBody()
  } catch (err) {
    report(err)
    if (ui && ui.body.children.length === 0) ui.body.append(brokenItem('p', 'members__empty'))
  }
}

function drawBody() {
  if (!ui || !room) return
  const data = found.get(room.id)
  const held = data ? data.meetings.length : 0
  ui.count.textContent = data ? (held === 1 ? t('1 held') : t('{count} held', { count: held })) : ''
  if (!data) {
    if (late === room.id) {
      const again = h('button', { type: 'button', class: 'btn btn--sm' }, t('Try again'))
      again.addEventListener(
        'click',
        safely(() => {
          showInsights(room)
        })
      )
      ui.body.replaceChildren(
        h('p', { class: 'members__empty' }, t('Something went wrong. Try again.')),
        again
      )
      return
    }
    ui.body.replaceChildren(h('p', { class: 'members__empty' }, t('Reading the meetings…')))
    return
  }
  if (data.meetings.length === 0) {
    ui.body.replaceChildren(
      h(
        'p',
        { class: 'members__empty' },
        t('No meetings held yet. After a call, it shows up here with how the talking went.')
      )
    )
    return
  }
  const parts = []
  if (data.series.length > 0) {
    parts.push(
      h('h3', { class: 'ins__label' }, t('Repeating meetings')),
      ...each(data.series, seriesCard, () => brokenItem('div', 'ins-series'))
    )
  }
  parts.push(h('h3', { class: 'ins__label' }, t('Every meeting')))
  parts.push(
    h(
      'div',
      { class: 'ins__list' },
      ...each(data.meetings, meetingRow, () => brokenItem('div', 'ins-meeting'))
    )
  )
  if (data.you.length > 0) {
    parts.push(...each([data.you], yourSpeaking, () => brokenItem('div', 'ins-you')))
  }
  ui.body.replaceChildren(...parts)
}

// A repeating meeting: its latest six as bars (how long each ran, a line where it was planned
// to end), the latest against the five before it, and who talks and who stays quiet
function seriesCard(series) {
  const occurrences = records(series.occurrences)
  const plannedMs = num(series.plannedMs)
  const longest = Math.max(1, plannedMs, ...occurrences.map((item) => num(item.durationMs)))
  const bars = h('div', { class: 'ins-bars' })
  for (const item of occurrences) {
    const height = Math.max(3, Math.round((num(item.durationMs) / longest) * 100))
    const over =
      typeof item.plannedMs === 'number' && num(item.durationMs) > num(item.plannedMs) * 1.1
    const bar = h(
      'button',
      {
        type: 'button',
        class: 'ins-bar',
        title: t('Open the notes of that meeting'),
        'aria-label': t('{day}: ran {length}', {
          day: shortDay(item.startedAt),
          length: minutes(num(item.durationMs))
        })
      },
      h(
        'span',
        { class: 'ins-bar__track' },
        h('span', {
          class: 'ins-bar__fill' + (over ? ' ins-bar__fill--over' : ''),
          style: { height: height + '%' }
        })
      ),
      h('span', { class: 'ins-bar__day mono' }, shortDay(item.startedAt))
    )
    bar.addEventListener(
      'click',
      safely(() => open(item.callId))
    )
    bars.append(bar)
  }
  if (plannedMs) {
    const line = h('span', {
      class: 'ins-bars__planned',
      style: { bottom: 18 + Math.min(100, (plannedMs / longest) * 100) * 0.88 + 'px' },
      title: t('Planned: {length}', { length: minutes(plannedMs) })
    })
    bars.append(line)
  }
  const latest = occurrences[occurrences.length - 1]
  const facts = [t('Latest ran {length}', { length: minutes(num(latest.durationMs)) })]
  if (plannedMs) facts.push(t('planned {length}', { length: minutes(plannedMs) }))
  if (num(latest.decisions) > 0) {
    facts.push(
      latest.decisions === 1 ? t('1 decision') : t('{count} decisions', { count: latest.decisions })
    )
  }
  if (typeof series.previousMs === 'number') {
    facts.push(
      t('the {count} before: {length} on average', {
        count: occurrences.length - 1,
        length: minutes(num(series.previousMs))
      })
    )
  }
  const people = h(
    'ul',
    { class: 'ins-people' },
    ...each(
      records(series.people),
      (person) =>
        h(
          'li',
          { class: 'ins-person' },
          face(person.key, 22),
          h('span', { class: 'ins-person__name' }, personName(person.key)),
          shareBar(num(person.share)),
          h('span', { class: 'ins-person__pct mono' }, Math.round(num(person.share) * 100) + '%'),
          num(person.quiet) > 0
            ? h(
                'span',
                {
                  class: 'ins-person__quiet',
                  title:
                    num(person.present) === 1
                      ? t('Spoke less than half of an even share in the one meeting they were in')
                      : t('Spoke less than half of an even share in {count} of {total} meetings', {
                          count: num(person.quiet),
                          total: num(person.present)
                        })
                },
                t('quiet {count}/{total}', { count: num(person.quiet), total: num(person.present) })
              )
            : null
        ),
      () => brokenItem('li', 'ins-person')
    )
  )
  return h(
    'section',
    { class: 'ins-series' },
    h(
      'header',
      { class: 'ins-series__head' },
      h('h4', { class: 'ins-series__title' }, textOf(series.title, 200) || t('Meeting')),
      h(
        'span',
        { class: 'ins-series__freq' },
        t('{freq} · the latest {count}', {
          freq: freqLabel(series.freq),
          count: occurrences.length
        })
      )
    ),
    bars,
    h('p', { class: 'ins-series__facts' }, facts.join(' · ')),
    people
  )
}

// One held meeting: what it was, when, how long against what was planned, who talked, tasks
function meetingRow(item) {
  const facts = [minutes(num(item.durationMs))]
  if (typeof item.plannedMs === 'number') {
    facts.push(t('planned {length}', { length: minutes(num(item.plannedMs)) }))
  }
  if (num(item.decisions) > 0) {
    facts.push(
      item.decisions === 1 ? t('1 decision') : t('{count} decisions', { count: item.decisions })
    )
  }
  const tasks = item.tasks && typeof item.tasks === 'object' ? item.tasks : {}
  if (num(tasks.total) > 0) {
    facts.push(
      (num(tasks.total) === 1
        ? t('{done} of 1 task done', { done: num(tasks.done) })
        : t('{done} of {total} tasks done', { done: num(tasks.done), total: num(tasks.total) })) +
        (num(tasks.late) > 0
          ? ' · ' + (num(tasks.late) === 1 ? t('1 late') : t('{count} late', { count: tasks.late }))
          : '')
    )
  }
  const talking = records(item.people).filter((p) => num(p.talkMs) > 0)
  const bar = h('div', { class: 'ins-split', 'aria-hidden': 'true' })
  for (const person of talking) {
    bar.append(
      h('span', {
        class: 'ins-split__part',
        style: {
          flexGrow: String(num(person.share)),
          background: `var(--look-${lookOfKey(person.key)})`
        }
      })
    )
  }
  const names = talking.map(
    (person) => personName(person.key) + ' ' + Math.round(num(person.share) * 100) + '%'
  )
  const row = h(
    'button',
    { type: 'button', class: 'ins-meeting', title: t('Open the notes of that meeting') },
    h(
      'span',
      { class: 'ins-meeting__top' },
      h('span', { class: 'ins-meeting__title' }, textOf(item.title, 200) || t('Call')),
      h('span', { class: 'ins-meeting__when mono' }, dayAndTime(item.startedAt))
    ),
    h('span', { class: 'ins-meeting__facts' }, facts.join(' · ')),
    bar,
    names.length > 0
      ? h('span', { class: 'ins-meeting__who' }, names.join(' · '))
      : h('span', { class: 'ins-meeting__who' }, t('No mic picked up anyone’s sound.'))
  )
  row.addEventListener(
    'click',
    safely(() => open(item.callId))
  )
  return row
}

// Your speaking over your latest meetings: yours alone, from your own transcript
function yourSpeaking(you) {
  const list = h('ul', { class: 'ins-you__list' })
  const rows = each(
    you,
    (item) => {
      const bits = []
      if (num(item.wpm) > 0) bits.push(t('{count} words a minute', { count: item.wpm }))
      if (Number.isFinite(item.fillersPerMinute)) {
        bits.push(t('{count} fillers a minute', { count: item.fillersPerMinute.toFixed(1) }))
      }
      if (num(item.pauses) > 0) {
        bits.push(
          num(item.pauses) === 1
            ? t('1 long pause')
            : t('{count} long pauses', { count: item.pauses })
        )
      }
      const row = h(
        'li',
        {},
        h(
          'button',
          { type: 'button', class: 'ins-you__row', title: t('Open the notes of that meeting') },
          h('span', { class: 'ins-you__when mono' }, shortDay(item.startedAt)),
          h('span', { class: 'ins-you__title' }, textOf(item.title, 200) || t('Call')),
          h(
            'span',
            { class: 'ins-you__bits' },
            bits.join(' · ') ||
              (num(item.words) === 1 ? t('1 word') : t('{count} words', { count: num(item.words) }))
          )
        )
      )
      row.firstChild.addEventListener(
        'click',
        safely(() => open(item.callId))
      )
      return row
    },
    () => brokenItem('li')
  )
  list.append(...rows)
  return h(
    'section',
    { class: 'ins-you' },
    h('h3', { class: 'ins__label' }, t('Your speaking')),
    list,
    h(
      'p',
      { class: 'ins-you__note' },
      t(
        'Signals from your own transcript, meeting by meeting: not a diagnosis. Only you see this; nobody else’s is ever read this way.'
      )
    )
  )
}

function open(callId) {
  events.emit('open-notes', { roomId: room.id, callId, tab: 'insights' })
}

function shareBar(share) {
  return h(
    'span',
    { class: 'ins-share', 'aria-hidden': 'true' },
    h('span', { class: 'ins-share__fill', style: { width: Math.round(share * 100) + '%' } })
  )
}

function face(key, size) {
  const member = room.members.get(key)
  const me = getMe()
  const person = member || (me?.key === key ? me : null)
  return personAvatar({
    key,
    photo: person?.photo,
    name: person?.name || '#',
    look: person?.look ?? lookOfKey(key),
    size
  })
}

function lookOfKey(key) {
  const member = room.members.get(key)
  return member?.look ?? lookOf(key)
}

function personName(key) {
  return getMe()?.key === key ? t('You') : nameOf(room, key)
}

function freqLabel(freq) {
  if (freq === 'daily') return t('Daily')
  if (freq === 'weekdays') return t('Weekdays')
  if (freq === 'weekly') return t('Weekly')
  if (freq === 'biweekly') return t('Every two weeks')
  if (freq === 'monthly') return t('Monthly')
  return t('Repeats')
}

// 18 min, 1 h 05 min; under a minute, "under a minute" (ui/duration.js)
function minutes(ms) {
  return lengthOf(ms)
}

function shortDay(ms) {
  if (!Number.isFinite(ms)) return ''
  return new Date(ms).toLocaleDateString(lang, { month: 'short', day: 'numeric' })
}

function dayAndTime(ms) {
  if (!Number.isFinite(ms)) return ''
  const date = new Date(ms)
  return (
    date.toLocaleDateString(lang, { month: 'short', day: 'numeric' }) +
    ' · ' +
    date.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  )
}
