import * as bus from '../../bus.js'
import * as ai from '../../ai.js'
import { getMe } from '../../me.js'
import { t, lang } from '../../i18n.js'
import { attempt, listOf, safely } from '../../safe.js'
import { lookOf } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { clock } from '../call/insights.js'
import { nextToEdit, putOnNext } from '../call/next-meeting.js'
import { meetingOf as scheduled, repeats } from '../schedule/state.js'
import * as afterCall from '../../after-call.js'
import { sourceRow, approveBlock } from '../call/approve.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { members, tasks, who, nameOf, el, shownMinutes, sourceNow } from './state.js'
import { preparingCard, preparedError } from './steps.js'
import { foundView } from './found.js'
import { slideFrame, slideKind } from './transcript.js'
import { slideId } from './slides-model.js'

export function minutesView(roomId, callId, notes, { open, root, render, writing, onWrite }) {
  const view = el('div', 'notes-minutes')
  const state = writing
  if (state) {
    const card = el('div', 'notes-progress')
    const text =
      state.phase === 'download'
        ? t('Downloading the notes model, once ({percent}%)', {
            percent: Math.round(state.percentage)
          })
        : state.phase === 'reading'
          ? t('Reading the transcript…')
          : state.percentage
            ? t('Writing the minutes on this computer ({percent}%)', {
                percent: Math.round(state.percentage)
              })
            : t('Writing the minutes on this computer…')
    const bar = el('span', 'notes-progress__bar')
    const measured = state.phase !== 'reading' && state.percentage > 0
    const fill = el('i', 'notes-progress__fill' + (measured ? '' : ' notes-progress__fill--busy'))
    if (measured) fill.style.width = Math.min(100, state.percentage) + '%'
    bar.append(fill)
    card.append(el('p', 'notes-progress__text', text), bar)
    view.append(card)
    return view
  }
  const after = afterCall.stateOf(callId)
  if (after?.rows) view.append(preparingCard(roomId, callId, after))
  else if (after?.error) view.append(preparedError(roomId, callId, after.error))
  const minutes = shownMinutes(open, notes)
  const agenda = agendaView(notes, minutes)
  if (!minutes) {
    if (agenda) view.append(agenda)
    const empty = el('div', 'notes-blank')
    const spoken = notes.segments.some((segment) => segment.text)
    const noModel = ai.noModel('llm')
    empty.append(
      el(
        'h2',
        'notes-blank__title',
        noModel ? t('No minutes on this computer: no model') : t('No minutes yet')
      ),
      el(
        'p',
        'notes-blank__text',
        noModel
          ? t('Download a model in Settings → Notes & AI')
          : spoken
            ? after?.step || after?.rows?.minutes?.state === 'waiting'
              ? t('They are being written on this computer.')
              : t(
                  'Write them now, on this computer. If the room has no minutes of this call yet, everyone in it gets yours.'
                )
            : t(
                'Nothing in this call was transcribed. People who turn on "Transcribe my voice" in Settings → Notes & AI are in the transcript.'
              )
      )
    )
    if (spoken && !noModel && !after?.step && after?.rows?.minutes?.state !== 'waiting') {
      const write = el('button', 'btn btn--primary notes-blank__write')
      write.type = 'button'
      write.append(icon('sparkle'), document.createTextNode(t('Write minutes')))
      write.addEventListener('click', onWrite)
      empty.append(write)
    }
    view.append(empty, ...[callTasks(roomId, callId)].filter(Boolean))
    const finds = foundView(roomId, callId, notes)
    if (finds) view.append(finds)
    return view
  }

  const shared = notes.minutes || null
  const source = sourceNow(open, notes)
  const row = attempt(
    () =>
      sourceRow(source, shared, {
        nameOf: (key) => nameOf(roomId, key),
        picked: open.source,
        onPick: (value) => {
          open.source = value
          render()
          root.querySelector('.notes-source__seg [aria-checked="true"]')?.focus()
        }
      }),
    null
  )
  if (row) view.append(row)
  if (minutes.summary) view.append(el('p', 'notes-minutes__summary', minutes.summary))
  if (agenda) view.append(agenda)
  const moments = momentsOf(open, roomId, callId, minutes, notes)
  const heard = (item, at) => {
    if (at) item.append(momentChip(roomId, at, open, render))
    return item
  }
  view.append(
    aiSection(
      t('Decisions'),
      listOf(minutes.decisions).map((text, i) => [text, moments?.decisions?.[i]]),
      ([text, at]) => heard(listItem('check', text), at),
      t('The AI’s words · in Decisions once someone adds one')
    ),
    aiSection(
      t('Action items'),
      listOf(minutes.actionItems).map((action, i) => [action, moments?.actionItems?.[i]]),
      ([action, at]) => heard(actionItem(action), at),
      t('The AI’s words · tasks once someone adds them')
    ),
    ...[callTasks(roomId, callId)].filter(Boolean),
    section(
      t('Topics'),
      listOf(minutes.topics).map((topic, i) => [topic, moments?.topics?.[i]]),
      ([topic, at]) => {
        const item = el('li', 'notes-topic')
        item.append(
          el('strong', 'notes-topic__title', topic.title),
          el('p', 'notes-topic__text', topic.summary)
        )
        const slide = at && listOf(notes.slides).find((one) => slideId(one) === slideId(at))
        if (!slide) return item
        const chip = el(
          'button',
          'chip chip--btn chip--mono notes-item__moment notes-topic__slide',
          t('Shown at {time} · {what}', { time: clock(slide.startMs), what: slideKind(slide) })
        )
        chip.type = 'button'
        chip.title = t('Open the transcript at this slide')
        chip.addEventListener(
          'click',
          safely(() => openSlide(slide, open, render))
        )
        item.append(chip)
        return item
      }
    ),
    ...(listOf(notes.slides).length === 0
      ? []
      : [
          section(t('Slides'), listOf(notes.slides), (slide) => {
            const item = el('li', 'notes-slide')
            const button = el('button', 'notes-slide__open')
            button.type = 'button'
            button.title = t('Open the transcript at this slide')
            const words = el('span', 'notes-slide__words')
            words.append(
              el('span', 'notes-slide__when mono', clock(slide.startMs) + ' · ' + slideKind(slide))
            )
            if (slide.text) {
              const text = el('span', 'notes-slide__text', slide.text)
              text.dir = 'auto'
              text.translate = false
              words.append(text)
            }
            button.append(...[slideFrame(slide), words].filter(Boolean))
            button.addEventListener(
              'click',
              safely(() => openSlide(slide, open, render))
            )
            item.append(button)
            return item
          })
        ]),
    section(t('Open questions'), minutes.openQuestions, (text) => listItem('info', text)),
    section(t('Next steps'), minutes.nextSteps, (text) => listItem('chevronRight', text))
  )
  const foot = aiNotice('notes-minutes__foot')
  const again = el('button', 'btn btn--quiet notes-minutes__again')
  again.type = 'button'
  again.append(icon('sparkle'), document.createTextNode(t('Write them again')))
  again.addEventListener('click', onWrite)
  view.append(foot)
  if (source.roomShown) {
    const block = attempt(
      () =>
        approveBlock(roomId, callId, shared, {
          nameOf: (key) => nameOf(roomId, key),
          lookOf: (key) => who(roomId, key).look ?? lookOf(key),
          onApproved: () => bus.send('get-notes', { roomId, callId })
        }),
      null
    )
    if (block) view.append(block)
  }
  view.append(again)
  const finds = foundView(roomId, callId, notes)
  if (finds) view.append(finds)
  return view
}

function agendaView(notes, minutes) {
  const fromMinutes = minutes?.agenda
  const plan = agendaOf(notes)
  if (!fromMinutes?.length && plan.length === 0) return null
  const rows = fromMinutes?.length
    ? fromMinutes
    : plan.map((item) => ({
        title: item.title,
        covered: item.done,
        summary: '',
        plannedMin: item.minutes,
        spentMin: Math.round(item.spent / 60000),
        overMin:
          item.minutes && item.spent > item.minutes * 60000
            ? Math.round(item.spent / 60000) - item.minutes
            : 0
      }))
  const covered = rows.filter((row) => row.covered).length
  const box = el('section', 'notes-section notes-agenda')
  const head = el('h2', 'notes-section__title')
  head.append(
    document.createTextNode(t('Agenda')),
    el(
      'span',
      'notes-agenda__count mono',
      t('{covered} of {total} covered', { covered, total: rows.length })
    )
  )
  box.append(head)
  const ul = el('ul', 'notes-agenda__list')
  for (const row of rows) {
    const li = el('li', 'notes-agenda__item' + (row.covered ? ' is-covered' : ' is-missed'))
    const mark = el('span', 'notes-agenda__mark')
    mark.append(icon(row.covered ? 'check' : 'x'))
    const text = el('div', 'notes-agenda__text')
    text.append(el('strong', 'notes-agenda__title', row.title))
    if (row.summary) text.append(el('p', 'notes-agenda__summary', row.summary))
    else if (!row.covered) text.append(el('p', 'notes-agenda__missed', t('Not covered')))
    const time = el('span', 'notes-agenda__time mono')
    if (row.spentMin || row.plannedMin) {
      const spent = row.spentMin ? String(row.spentMin) : '—'
      time.textContent = row.plannedMin
        ? t('{spent} / {planned} min', { spent, planned: row.plannedMin })
        : t('{count} min', { count: spent })
    }
    li.append(mark, text, time)
    if (row.overMin > 0) {
      li.append(el('span', 'notes-agenda__over', t('+{count} min over', { count: row.overMin })))
    }
    ul.append(li)
  }
  box.append(ul)
  const left = rows.filter((row) => !row.covered)
  const meeting = notes.meeting
  const series = meeting ? scheduled(notes.roomId, meeting.id) : null
  if (left.length > 0 && series && repeats(series)) {
    const foot = el('div', 'notes-agenda__foot')
    if (nextToEdit(notes.roomId, meeting.id, meeting.date)) {
      const put = el('button', 'btn btn--sm', t('Put the rest on the next meeting'))
      put.type = 'button'
      put.addEventListener('click', () =>
        putOnNext(
          notes.roomId,
          meeting.id,
          meeting.date,
          left.map((row) => ({ title: row.title, minutes: row.plannedMin || 0 }))
        )
      )
      foot.append(put)
    } else {
      foot.append(
        el(
          'p',
          'notes-agenda__note',
          t('They will be offered at the next meeting, under Last time.')
        )
      )
    }
    box.append(foot)
  }
  return box
}

export function agendaOf(notes) {
  const items = notes.agenda?.items || notes.meeting?.agenda || []
  return items.map(({ title, minutes, spent = 0, done = false }) => ({
    title,
    minutes,
    spent,
    done
  }))
}

function section(title, list, item) {
  const box = el('section', 'notes-section')
  box.append(el('h2', 'notes-section__title', title))
  if (!list || list.length === 0) {
    box.append(el('p', 'notes-section__none', t('None')))
    return box
  }
  const ul = el('ul', 'notes-section__list')
  for (const entry of list) ul.append(item(entry))
  box.append(ul)
  return box
}

function listItem(name, text) {
  const item = el('li', 'notes-item')
  item.append(icon(name), el('span', 'notes-item__text', text))
  return item
}

let asking = 0

function momentsOf(open, roomId, callId, minutes, notes) {
  const words = {
    decisions: listOf(minutes.decisions),
    actionItems: listOf(minutes.actionItems),
    topics: listOf(minutes.topics).map((topic) => ({
      title: topic?.title,
      summary: topic?.summary
    }))
  }
  const key = JSON.stringify([words, notes.segments.length, listOf(notes.slides).length])
  if (open.moments?.key !== key) {
    open.moments = { key, ask: String(++asking), value: null }
    bus.send('get-moments', { roomId, callId, minutes: words, ask: open.moments.ask })
  }
  return open.moments.value
}

function momentChip(roomId, { key, startMs, name }, open, render) {
  const chip = el(
    'button',
    'chip chip--btn chip--mono notes-item__moment',
    t('Heard at {time}, {name}', { time: clock(startMs), name: name || nameOf(roomId, key) })
  )
  chip.type = 'button'
  chip.title = t('Open the transcript at this moment')
  chip.addEventListener(
    'click',
    safely(() => {
      Object.assign(open, { tab: 'transcript', at: startMs, found: startMs, key, mark: null })
      render()
    })
  )
  return chip
}

function openSlide(slide, open, render) {
  const id = slideId(slide)
  Object.assign(open, { tab: 'transcript', at: slide.startMs, found: null, key: null, mark: id })
  render()
}

function aiSection(title, list, item, hint) {
  const box = section(title, list, item)
  box.querySelector('.notes-section__title').append(el('span', 'notes-section__hint', hint))
  return box
}

function callTasks(roomId, callId) {
  const live = (tasks.get(roomId) || []).filter((task) => task.callId === callId)
  if (live.length === 0) return null
  const box = section(t('Tasks from this call'), live, (task) => liveTask(roomId, task))
  const undone = live.filter((task) => !task.done).length
  const hint =
    undone === 1
      ? t('Tasks of this room · 1 open')
      : t('Tasks of this room · {count} open', { count: undone })
  box.querySelector('.notes-section__title').append(el('span', 'notes-section__hint', hint))
  return box
}

function liveTask(roomId, task) {
  const item = el('li', 'notes-action notes-action--live' + (task.done ? ' is-done' : ''))
  const box = el('button', 'check notes-action__box')
  box.type = 'button'
  box.setAttribute('role', 'checkbox')
  box.setAttribute('aria-checked', String(task.done))
  box.setAttribute(
    'aria-label',
    task.done
      ? t('Mark as not done: {task}', { task: task.title })
      : t('Mark as done: {task}', { task: task.title })
  )
  box.append(icon('check'))
  box.addEventListener('click', () => {
    bus.send('set-task', { roomId, task: { id: task.id, done: !task.done } })
  })
  const member = (members.get(roomId) || []).find((person) => person.key === task.owner)
  const me = getMe()
  const owner =
    task.owner && me && task.owner === me.key
      ? t('You')
      : member
        ? member.name || '#' + member.tag
        : task.owner
  const overdue = !task.done && task.dueAt > 0 && task.dueAt < Date.now()
  const due = task.dueAt
    ? new Date(task.dueAt).toLocaleDateString(lang, {
        weekday: 'short',
        month: 'short',
        day: 'numeric'
      })
    : task.due
  item.append(
    box,
    el('span', 'notes-action__task', task.title),
    owner ? el('span', 'notes-action__owner', owner) : '',
    due
      ? el(
          'span',
          'notes-action__due mono' + (overdue ? ' is-late' : ''),
          overdue ? t('{day} · overdue', { day: due }) : due
        )
      : ''
  )
  return item
}

function actionItem(action) {
  const item = el('li', 'notes-action notes-action--ai')
  item.append(
    icon('chevronRight'),
    el('span', 'notes-action__task', action.task),
    action.owner ? el('span', 'notes-action__owner', action.owner) : '',
    action.due ? el('span', 'notes-action__due mono', action.due) : ''
  )
  return item
}
