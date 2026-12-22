import * as events from '../../events.js'
import * as afterCall from '../../after-call.js'
import * as found from '../../found.js'
import { icon } from '../../ui/icons.js'
import { t, lang } from '../../i18n.js'
import { getMe } from '../../me.js'
import { h } from './dom.js'
import { listOf, report, safely } from '../../safe.js'
import { lengthOf } from '../../ui/duration.js'
import { timeOf } from './format.js'
import { nameOf } from './state.js'
import { meetingOf as scheduledMeeting } from '../schedule/state.js'
import { nextToEdit, putOnNext, scheduleNext, weekAfter } from '../call/next-meeting.js'
import { callApprovals } from '../../ballots.js'
import { anyNew } from '../notes/comments-seen.js'
import { listenButton } from '../../read-aloud.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { missedState, retryMissed, canFollowUp, openFollowUp } from './missed.js'

const writing = new Map()

events.on('minutes-progress', ({ callId, state }) => {
  if (state) writing.set(callId, state)
  else writing.delete(callId)
})

export function callCards(room, call) {
  try {
    return [call.recap ? recapCard(room, call) : callCard(room, call)]
  } catch (err) {
    report(err)
    return []
  }
}

function recapCard(room, call) {
  const recap = call.recap
  const names = recap.people.map((key) => nameOf(room, key))
  const over = recap.plannedMin > 0 && recap.lengthMs > recap.plannedMin * 60000
  const length = recap.plannedMin
    ? t('{length} of {planned} planned', {
        length: lengthOf(recap.lengthMs),
        planned: lengthOf(recap.plannedMin * 60000)
      })
    : lengthOf(recap.lengthMs)
  const ticked = recap.checks.filter((item) => item.done).length
  const decisions = recap.decisions.length
  const tasks = recap.tasks.length
  const checks = recap.checks.length
  const toPanel = (panel) => () =>
    events.emit('open-panel', { roomId: room.id, panel, callId: call.id })
  const toNotes = (fields) => () =>
    events.emit('open-notes', { roomId: room.id, callId: call.id, ...fields })
  const tiles = [
    decisions > 0 &&
      tile(
        String(decisions),
        decisions === 1 ? t('decision') : t('decisions'),
        toPanel('decisions'),
        t('Open this call’s decisions')
      ),
    tasks > 0 &&
      tile(
        String(tasks),
        tasks === 1 ? t('new task') : t('new tasks'),
        toPanel('tasks'),
        t('Open the room’s tasks')
      ),
    checks > 0 &&
      tile(
        ticked + '/' + checks,
        checks === 1 ? t('note checked') : t('notes checked'),
        toNotes({ tab: 'notes' }),
        t('Open the call’s notes')
      )
  ].filter(Boolean)
  const marked =
    tiles.length > 0
      ? h('div', { class: 'recap-card__tiles' }, ...tiles)
      : h('p', { class: 'recap-card__none' }, t('Nothing was marked in this call'))
  const known = {
    marks: recap.decisions.map((item) => ({ kind: 'decision', text: item.text })),
    tasks: recap.tasks
  }
  const waits =
    found.waiting(call.id, known) +
    (found.openQuestions(call.id) || []).filter((item) => !item.status).length
  const local = []
  if (waits > 0) {
    const review = h(
      'button',
      { type: 'button', class: 'btn btn--sm recap-card__review' },
      t('Review')
    )
    review.addEventListener('click', () =>
      events.emit('open-notes', {
        roomId: room.id,
        callId: call.id,
        tab: 'minutes',
        section: 'found'
      })
    )
    local.push(
      h(
        'p',
        { class: 'recap-card__local recap-card__suggest' },
        h('span', { class: 'follow-ai' }, icon('sparkle'), t('AI on this computer')),
        h(
          'span',
          { class: 'recap-card__text' },
          waits === 1
            ? t('1 suggestion from the call is waiting')
            : t('{number} suggestions from the call are waiting', { number: waits })
        ),
        review
      )
    )
  }
  function tile(value, label, run, title) {
    const button = h(
      'button',
      { type: 'button', class: 'recap-card__tile', title },
      h('strong', { class: 'recap-card__num mono' }, value),
      h('span', { class: 'recap-card__label' }, label)
    )
    button.addEventListener('click', safely(run))
    return button
  }
  const section = (name, rows, more = 0) =>
    rows.length === 0
      ? null
      : h(
          'div',
          { class: 'recap-card__section' },
          h('strong', { class: 'recap-card__heading' }, name),
          ...rows.slice(0, RECAP_ROWS),
          rows.length > RECAP_ROWS || more
            ? h(
                'span',
                { class: 'recap-card__more mono' },
                t('+{count} more', { count: rows.length - RECAP_ROWS + more })
              )
            : null
        )
  const row = (text, extra, run = null) => {
    if (!run) {
      return h(
        'p',
        { class: 'recap-card__row' },
        h('span', { class: 'recap-card__text' }, text),
        extra
      )
    }
    const button = h(
      'button',
      { type: 'button', class: 'recap-card__row recap-card__row--go' },
      h('span', { class: 'recap-card__text' }, text),
      extra
    )
    button.addEventListener('click', safely(run))
    return button
  }
  const momentOf = (id, ms) =>
    Number.isFinite(ms) && ms >= 0
      ? toNotes({ tab: 'transcript', at: ms, mark: id })
      : toNotes({ tab: 'minutes' })
  const taskMoment = (task) => listOf(room.tasks).find((one) => one && one.id === task.id)?.momentMs
  const open = h('button', { type: 'button', class: 'btn btn--sm' }, t('Open notes'))
  open.addEventListener('click', safely(toNotes({})))
  const actions = h('div', { class: 'actions recap-card__actions' }, open)
  if (!room.secure) {
    const said = () =>
      [
        recap.title || call.minutes?.title || t('Call'),
        names.length > 0 ? t('{names} came', { names: list(names) }) : t('Nobody else came'),
        length,
        ...[
          [t('Decisions'), recap.decisions.map((item) => item.text)],
          [
            t('Tasks'),
            recap.tasks.map((task) =>
              [task.title, taskOwner(room, task.owner), task.due].filter(Boolean).join(', ')
            )
          ],
          [t('Not covered'), recap.undiscussed.map((item) => item.title)]
        ].flatMap(([name, lines]) => (lines.length ? [name, ...lines] : []))
      ].join('\n')
    actions.prepend(listenButton(room, said, recap.title || call.minutes?.title || t('Call')))
  }
  const schedule = h(
    'button',
    { type: 'button', class: 'btn btn--sm btn--primary' },
    t('Schedule the next one')
  )
  schedule.addEventListener('click', () => scheduleNext(room.id, nextSeed(room, call)))
  if (recap.undiscussed.length > 0 && nextToEdit(room.id, recap.meetingId, recap.occurrence)) {
    const put = h(
      'button',
      { type: 'button', class: 'btn btn--sm' },
      t('Put the rest on the next meeting')
    )
    put.addEventListener('click', () =>
      putOnNext(room.id, recap.meetingId, recap.occurrence, recap.undiscussed)
    )
    actions.append(put)
  }
  if (canFollowUp(room, call)) {
    const follow = h('button', { type: 'button', class: 'btn btn--sm' }, t('Draft a follow-up'))
    follow.addEventListener(
      'click',
      safely(() => openFollowUp(room, call))
    )
    actions.append(follow)
  }
  actions.append(schedule)
  const head = h(
    'button',
    { type: 'button', class: 'call-card__open recap-card__open' },
    h('span', { class: 'call-card__mark', 'aria-hidden': 'true' }, icon('phone')),
    h(
      'span',
      { class: 'call-card__text' },
      h('span', { class: 'recap-card__eyebrow mono' }, t('RECAP')),
      h(
        'span',
        { class: 'call-card__title recap-card__title' },
        recap.title || call.minutes?.title || t('Call')
      ),
      h(
        'span',
        { class: 'call-card__meta' },
        timeOf(call.startedAt) + ' · ',
        h('span', { class: 'recap-card__length mono' + (over ? ' is-over' : '') }, length)
      )
    ),
    callChip(call)
  )
  head.addEventListener('click', safely(toNotes({})))
  return h(
    'li',
    { class: 'call-card recap-card', 'aria-label': t('Recap') },
    h(
      'div',
      { class: 'recap-card__box' },
      head,
      h(
        'p',
        { class: 'recap-card__who' },
        names.length > 0 ? t('{names} came', { names: list(names) }) : t('Nobody else came')
      ),
      approvedLine(room, call),
      commentsLine(room, call),
      missedBox(missedState(room, call), section, row, momentOf),
      marked,
      ...local,
      section(
        t('Decisions'),
        recap.decisions.map((item) => row(item.text, null, momentOf(item.id, item.momentMs)))
      ),
      section(
        t('Tasks'),
        recap.tasks.map((task) =>
          row(
            task.title,
            task.owner || task.due
              ? h(
                  'span',
                  { class: 'recap-card__owner' },
                  [taskOwner(room, task.owner), task.due].filter(Boolean).join(' · ')
                )
              : null,
            momentOf(task.id, taskMoment(task))
          )
        )
      ),
      section(
        t('Notes'),
        recap.checks.map((item) =>
          row((item.done ? '✓ ' : '☐ ') + item.text, null, toNotes({ tab: 'notes' }))
        )
      ),
      section(
        t('Not covered'),
        recap.undiscussed.map((item) => row(item.title))
      ),
      actions
    )
  )
}

const RECAP_ROWS = 4

function approvedLine(room, call) {
  const approved = callApprovals(room.id, call.id)
  if (!approved || approved.by.length === 0) return null
  const me = getMe()?.key
  const keys = [...approved.by].sort((a, b) => (a === me ? -1 : b === me ? 1 : 0))
  const names = keys.map((key) => (key === me ? t('you') : nameOf(room, key)))
  const shown =
    names.length <= 3
      ? list(names)
      : t('{first}, {second} and {count} more', {
          first: names[0],
          second: names[1],
          count: names.length - 2
        })
  return h(
    'p',
    { class: 'recap-card__approved' },
    icon('checkCircle'),
    h('span', {}, t('Minutes approved by {names}', { names: shown }))
  )
}

function taskOwner(room, owner) {
  if (!/^[0-9a-f]{64}$/.test(owner)) return owner
  return owner === getMe()?.key ? t('You') : nameOf(room, owner)
}

function missedBox(state, section, row, momentOf) {
  if (!state || state.phase === 'nothing') return null
  const shown = state.summary && state.phase !== 'failed'
  const text = shown
    ? state.summary
    : {
        idle: () => t('You weren’t in this call. Get a short summary written on this computer.'),
        reading: () => t('Reading the room…'),
        held: () => t('It’s written once your call ends.'),
        writing: () => t('Writing it on this computer…'),
        'no-model': () =>
          t(
            'Download a model in Settings → Notes & AI to get a short summary. The facts are below.'
          ),
        failed: () => t("Couldn't write the summary: {error}", { error: t(state.error) })
      }[state.phase]?.() || ''
  const idle = state.phase === 'idle'
  let again = null
  if (idle || state.phase === 'failed') {
    again = h(
      'button',
      { type: 'button', class: 'btn btn--sm ' + (idle ? 'btn--primary' : 'btn--quiet') },
      idle ? t('Catch me up') : t('Try again')
    )
    again.addEventListener(
      'click',
      safely(() => retryMissed(state.callId))
    )
  }
  return h(
    'section',
    { class: 'recap-missed', 'aria-label': t('What you missed') },
    h(
      'div',
      { class: 'recap-missed__head' },
      h('strong', { class: 'recap-missed__title' }, t('What you missed')),
      h('span', { class: 'prepare__tag mono' }, t('AI · ON THIS COMPUTER'))
    ),
    h('p', { class: 'recap-missed__text' + (shown ? '' : ' is-muted') }, text),
    again,
    section(
      t('Open questions'),
      state.questions.map((item) => row(item.text, null, momentOf(null, item.momentMs)))
    ),
    state.phase === 'done' ? aiNotice() : null
  )
}

function list(names) {
  try {
    return new Intl.ListFormat(lang === 'en' ? undefined : lang, {
      style: 'long',
      type: 'conjunction'
    }).format(names)
  } catch {
    return names.join(', ')
  }
}

function nextSeed(room, call) {
  const recap = call.recap
  const data = recap.meetingId ? scheduledMeeting(room.id, recap.meetingId) : null
  const began = new Date(call.startedAt + 7 * 24 * 60 * 60 * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return {
    title: recap.title || '',
    minutes: recap.plannedMin || undefined,
    template: data?.template,
    date:
      weekAfter(recap.occurrence) ||
      began.getFullYear() + '-' + pad(began.getMonth() + 1) + '-' + pad(began.getDate()),
    time: data?.time || pad(began.getHours()) + ':' + pad(began.getMinutes() >= 30 ? 30 : 0),
    tz: data?.tz,
    agenda: recap.agenda,
    people: recap.people.map((key) => nameOf(room, key))
  }
}

function callChip(call) {
  const state = writing.get(call.id)
  const afterState = afterCall.stateOf(call.id)
  const after = afterState?.step
  return state
    ? h('span', { class: 'call-card__chip is-writing' }, t('Writing minutes…'))
    : afterState?.voices
      ? h('span', { class: 'call-card__chip is-ready' }, t('Name the voices'))
      : after && after !== 'waiting'
        ? h(
            'span',
            { class: 'call-card__chip is-writing' },
            after === 'minutes' ? t('Writing minutes…') : t('Preparing your notes…')
          )
        : call.minutes
          ? h('span', { class: 'call-card__chip is-ready' }, t('Minutes ready'))
          : call.segments > 0
            ? h('span', { class: 'call-card__chip' }, t('Transcript'))
            : h('span', { class: 'call-card__chip' }, t('Notes'))
}

function callCard(room, call) {
  const minutes = call.minutes
  const names = call.people.map((key) => nameOf(room, key))
  const meta =
    timeOf(call.startedAt) +
    ' · ' +
    lengthOf(call.endedAt - call.startedAt) +
    ' · ' +
    (names.length <= 3
      ? names.join(', ')
      : names.slice(0, 2).join(', ') + ' +' + (names.length - 2))
  const chip = callChip(call)
  const open = h(
    'button',
    { type: 'button', class: 'call-card__open' },
    h('span', { class: 'call-card__mark', 'aria-hidden': 'true' }, icon('phone')),
    h(
      'span',
      { class: 'call-card__text' },
      h('span', { class: 'call-card__title' }, minutes?.title || t('Call')),
      h('span', { class: 'call-card__meta' }, meta)
    ),
    chip
  )
  open.addEventListener('click', () => {
    events.emit('open-notes', { roomId: room.id, callId: call.id })
  })
  return h(
    'li',
    { class: 'call-card' },
    open,
    minutes ? approvedLine(room, call) : null,
    commentsLine(room, call)
  )
}

function commentsLine(room, call) {
  const count = Number.isInteger(call.comments) ? call.comments : 0
  if (count === 0) return null
  const fresh = anyNew(room.id, call)
  const line = h(
    'button',
    { type: 'button', class: 'call-card__comments' + (fresh ? ' is-new' : '') },
    icon('message'),
    h(
      'span',
      {},
      count === 1 ? t('1 comment on the call') : t('{count} comments on the call', { count })
    ),
    fresh ? h('span', { class: 'call-card__new' }, t('New|comments')) : null
  )
  line.addEventListener(
    'click',
    safely(() => events.emit('open-notes', { roomId: room.id, callId: call.id, tab: 'comments' }))
  )
  return line
}
