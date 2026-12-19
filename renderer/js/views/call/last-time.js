// "Last time": a repeating meeting opens with what its previous occurrence left in the
// room, on a card at the top of the lobby and of the call's Agenda tab. No AI: the decisions that
// were marked, the tasks still open, the notes and what the agenda never got to, all read from
// what the room holds (workers/lib/recap.js). The card keeps one size (its header and a body of
// a fixed height that scrolls inside), so nothing around it moves while the answer comes. A
// meeting that is not a repeating one has none, and in a secure room the worker refuses it.
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { h } from '../chat/dom.js'
import { meetingOf, repeats } from '../schedule/state.js'
import { t, clockLocale, capital } from '../../i18n.js'
import { report, attempt, safely, each, listOf, numberOf, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { aiNotice } from '../../ui/ai-notice.js'

const FOLDED = 'capy:last-time-folded'
const WAIT = 20000 // ms the room gets to answer before the card says it didn't

export function hasLastTime(roomId, meetingId) {
  return attempt(() => {
    const meeting = meetingId ? meetingOf(roomId, meetingId) : null
    return !!meeting && repeats(meeting)
  }, false)
}

// The card for one occurrence: { roomId, meetingId, occurrence (YYYY-MM-DD), who(key),
// agendaTitles() → the titles already on this agenda, onAdd(items) → add the ones left over
// (only in the call) }. Returns { element, close }, or null for a meeting that doesn't repeat
export function lastTimeCard(options) {
  // (a card that can't be made is no card: the lobby and the agenda go on without it)
  return attempt(() => makeCard(options), null)
}

function makeCard({ roomId, meetingId, occurrence, who, agendaTitles, onAdd }) {
  if (!hasLastTime(roomId, meetingId)) return null
  const title = h('span', { class: 'last-time__title' }, t('Last time'))
  const when = h('span', { class: 'last-time__when mono' }, t('Looking…'))
  const fold = h('button', {
    type: 'button',
    class: 'btn btn--sm btn--icon btn--quiet last-time__fold',
    'aria-label': t('Fold Last time')
  })
  fold.append(icon('chevronDown'))
  const head = h(
    'div',
    { class: 'last-time__head' },
    h('span', { class: 'last-time__text' }, title, when),
    fold
  )
  const body = h('div', { class: 'last-time__body', tabindex: '0' })
  const element = h('section', { class: 'last-time', 'aria-label': t('Last time') }, head, body)
  // Folded until someone opens it (this device remembers the choice): its header already says
  // what it holds, so the call's panel and the lobby keep their room for what is on now
  let folded = true
  try {
    folded = localStorage.getItem(FOLDED) !== '0'
  } catch {
    // no storage: it stays folded
  }
  const show = () => {
    element.classList.toggle('is-folded', folded)
    fold.setAttribute('aria-expanded', String(!folded))
  }
  fold.addEventListener('click', () => {
    folded = !folded
    show()
    try {
      localStorage.setItem(FOLDED, folded ? '1' : '0') // what this person chose, only
    } catch {
      // not kept
    }
  })
  show()

  let found = null
  let timer = null
  const draw = () => {
    try {
      const last = found?.last
      if (!last || typeof last !== 'object') {
        when.textContent = t('none before')
        body.replaceChildren(
          h(
            'p',
            { class: 'last-time__empty' },
            t('Nothing came before this one yet. It is the first.')
          )
        )
        return
      }
      when.textContent = [dateText(last.occurrence), ...counts(last)].filter(Boolean).join(' · ')
      body.replaceChildren(...sections(last, { who, agendaTitles, onAdd }))
    } catch (err) {
      report(err)
      when.textContent = ''
      body.replaceChildren(brokenItem('p', 'last-time__empty'))
    }
  }

  // The room's answer didn't come, or was an error: the card says so and asks again on a click
  const failed = (message) => {
    clearTimeout(timer)
    found = null
    when.textContent = t('The room did not answer')
    const again = h(
      'button',
      { type: 'button', class: 'btn btn--sm last-time__again' },
      t('Try again')
    )
    again.addEventListener('click', safely(ask))
    body.replaceChildren(h('p', { class: 'last-time__empty' }, message), again)
  }
  const ask = () => {
    when.textContent = t('Looking…')
    clearTimeout(timer)
    timer = setTimeout(
      safely(() => failed(t('The room did not answer'))),
      WAIT
    )
    bus.send('get-last-time', { roomId, meetingId, occurrence })
  }

  const offs = [
    bus.on(
      'last-time',
      safely((message) => {
        if (
          message?.roomId === roomId &&
          message.meetingId === meetingId &&
          message.occurrence === occurrence
        ) {
          clearTimeout(timer)
          found = message
          draw()
        }
      })
    ),
    bus.on(
      'error',
      safely((message) => {
        if (message?.request === 'get-last-time' && message.roomId === roomId) {
          failed(t(textOf(message.message, 300)))
        }
      })
    )
  ]
  ask()
  // redraw(): the agenda changed, so what it already has changes what can be added to it
  return {
    element,
    close: () => {
      clearTimeout(timer)
      for (const off of offs) off?.()
    },
    redraw: () => found && draw()
  }
}

function counts(last) {
  const out = []
  const decisions = listOf(last.decisions).length
  const tasks = listOf(last.tasks).length
  if (decisions > 0) {
    out.push(decisions === 1 ? t('1 decision') : t('{count} decisions', { count: decisions }))
  }
  if (tasks > 0) out.push(tasks === 1 ? t('1 open') : t('{count} open', { count: tasks }))
  return out
}

function sections(last, { who, agendaTitles, onAdd }) {
  const out = []
  const section = (name, count, ...rows) =>
    out.push(
      h(
        'div',
        { class: 'last-time__section' },
        h(
          'strong',
          { class: 'last-time__label' },
          name,
          count ? h('span', { class: 'mono' }, ' ' + count) : null
        ),
        ...rows
      )
    )
  // A part of the card whose records can't be drawn is a line saying so; the others stay
  const part = (draw) => {
    try {
      draw()
    } catch (err) {
      report(err)
      out.push(brokenItem('div', 'last-time__section'))
    }
  }
  const row = () => brokenItem('p', 'last-time__row')
  const decisions = listOf(last.decisions)
  const tasks = listOf(last.tasks)
  if (decisions.length > 0) {
    part(() =>
      section(
        t('Decisions'),
        decisions.length,
        ...each(
          decisions,
          (item) => h('p', { class: 'last-time__row' }, textOf(item?.text, 500)),
          row
        )
      )
    )
  }
  if (tasks.length > 0) {
    part(() =>
      section(
        t('Still open'),
        tasks.length,
        ...each(
          tasks,
          (task) =>
            h(
              'p',
              { class: 'last-time__row last-time__task' },
              h('i', { class: 'last-time__box', 'aria-hidden': 'true' }),
              h('span', { class: 'last-time__task-title' }, textOf(task?.title, 500)),
              ownerText(task, who)
            ),
          row
        )
      )
    )
  }
  part(() => {
    const taken = new Set(
      listOf(attempt(() => agendaTitles?.(), [])).map((title) =>
        textOf(title, 500).trim().toLowerCase()
      )
    )
    const left = listOf(last.undiscussed).filter(
      (item) => !taken.has(textOf(item?.title, 500).trim().toLowerCase())
    )
    if (left.length === 0) return
    const add = onAdd
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn btn--sm last-time__add',
            onclick: safely(() => onAdd(left))
          },
          t('Add to this agenda')
        )
      : null
    section(
      t('Not covered'),
      left.length,
      ...each(left, (item) => h('p', { class: 'last-time__row' }, textOf(item?.title, 500)), row),
      add
    )
  })
  part(() => {
    const notes = last.notes && typeof last.notes === 'object' ? last.notes : {}
    const lines = listOf(notes.lines)
    if (!notes.summary && lines.length === 0) return
    const rows = []
    if (notes.summary) {
      rows.push(
        h('p', { class: 'last-time__row last-time__summary' }, textOf(notes.summary, 2000)),
        aiNotice('last-time__notice')
      )
    }
    rows.push(
      ...each(
        lines,
        (line) => {
          const mark =
            line.kind === 'check' ? (line.done ? '✓ ' : '☐ ') : line.kind === 'bullet' ? '• ' : ''
          return h(
            'p',
            { class: 'last-time__row' + (line.kind === 'heading' ? ' last-time__heading' : '') },
            mark + textOf(line.text, 500)
          )
        },
        row
      )
    )
    section(
      t('From the notes'),
      numberOf(notes.total) > 0
        ? t('{open} of {total} to do', { open: numberOf(notes.open), total: numberOf(notes.total) })
        : '',
      ...rows
    )
  })
  if (out.length === 0) {
    out.push(h('p', { class: 'last-time__empty' }, t('Nothing was written down last time.')))
  }
  return out
}

function ownerText(task, who) {
  const owner = textOf(task?.owner, 80)
  const key = /^[0-9a-f]{64}$/.test(typeof task?.owner === 'string' ? task.owner : '')
    ? who(task.owner)
    : null
  const name = key ? textOf(key.name, 80) || '#' + textOf(key.tag, 16) : owner
  const text = [name, textOf(task?.due, 40)].filter(Boolean).join(' · ')
  return text ? h('span', { class: 'last-time__owner' }, text) : null
}

function dateText(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return ''
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  if (Number.isNaN(date.getTime())) return ''
  return capital(date.toLocaleDateString(clockLocale, { day: 'numeric', month: 'short' }))
}
