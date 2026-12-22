import * as ai from '../../ai.js'
import * as events from '../../events.js'
import * as afterCall from '../../after-call.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { attempt, report, safely } from '../../safe.js'
import { clock } from '../call/insights.js'
import { shareMyNotes } from '../call/my-notes.js'
import * as model from '../call/my-notes-model.js'
import { nameOf, el } from './state.js'

const jobs = new Map()

export function hasMine(mine) {
  return model.written(mine?.lines).length > 0
}

export function mineView(roomId, callId, notes, mine, { jump, render }) {
  const view = el('section', 'my-notes-view')
  const head = el('header', 'my-notes-view__head')
  const lock = el('span', 'my-notes-view__private')
  lock.append(
    icon('lock'),
    document.createTextNode(t('Only you see these. They stay on this computer.'))
  )
  head.append(el('h2', 'my-notes-view__title', t('My notes')), lock)
  view.append(head, card(roomId, callId, notes, mine, render))

  const list = el('ol', 'my-notes-view__list')
  for (const line of model.written(mine.lines)) {
    const item = attempt(() => lineView(line, model.pointsOf(mine.expanded, line.id), jump), null)
    if (item) list.append(item)
  }
  view.append(list)

  const foot = el('div', 'my-notes-view__foot')
  if (model.pointCount(mine.expanded) > 0) foot.append(aiNotice('my-notes-view__notice'))
  const share = el('button', 'btn btn--quiet my-notes__share')
  share.type = 'button'
  share.append(icon('share'), document.createTextNode(t('Share to shared notes…')))
  share.addEventListener(
    'click',
    safely(() => shareMyNotes({ roomId, callId, lines: mine.lines, expanded: mine.expanded }))
  )
  foot.append(share)
  view.append(foot)
  return view
}

function lineView(line, points, jump) {
  const item = el('li', 'my-notes-view__line')
  const own = el('div', 'my-notes-view__own')
  own.append(momentChip(line.ms, jump), el('p', 'my-notes-view__text', line.text))
  item.append(own)
  if (points.length > 0) {
    const ul = el('ul', 'my-notes-view__points')
    ul.setAttribute('aria-label', t('Added by the AI on this computer'))
    for (const point of points) {
      const li = el('li', 'my-notes-view__point')
      li.append(
        icon('sparkle'),
        el('span', 'my-notes-view__point-text', point.text),
        momentChip(point.ms, jump)
      )
      ul.append(li)
    }
    item.append(ul)
  }
  return item
}

function momentChip(ms, jump) {
  const chip = el('button', 'chip chip--btn chip--mono my-notes-view__moment', clock(ms))
  chip.type = 'button'
  chip.title = t('Open the transcript at this moment')
  chip.addEventListener(
    'click',
    safely(() => jump(ms))
  )
  return chip
}

function card(roomId, callId, notes, mine, render) {
  const box = el('div', 'my-notes-view__ai')
  const say = (text) => box.append(el('p', 'my-notes-view__ai-text', text))
  const state = jobs.get(callId) || null
  const after = afterCall.stateOf(callId)?.rows?.mynotes || null
  const spoken = notes.segments.some((segment) => segment.text)
  const kept = model.pointCount(mine.expanded) > 0 || !!mine.expanded
  const fresh = model.current(mine.lines, mine.expanded)

  if (state?.phase === 'writing' || after?.state === 'running' || after?.state === 'waiting') {
    box.setAttribute('aria-busy', 'true')
    const row = state?.phase === 'writing' ? state : after
    const counted = Number.isInteger(row.done) && Number.isInteger(row.total) && row.total > 1
    say(
      row.state === 'waiting'
        ? t('Your notes are read on this computer after the chapters.')
        : counted
          ? t('Adding points on this computer · {done} of {total} lines', row)
          : t('Adding points on this computer…')
    )
    const bar = el('span', 'notes-step__bar')
    const fill = el('i', 'notes-step__fill' + (counted ? '' : ' is-busy'))
    if (counted) fill.style.width = Math.round((row.done / row.total) * 100) + '%'
    bar.append(fill)
    box.append(bar)
    return box
  }
  if (!spoken) {
    say(
      t(
        'Nothing in this call was transcribed. People who turn on "Transcribe my voice" in Settings → Notes & AI are in the transcript.'
      )
    )
    return box
  }
  if (state?.phase === 'no-model' || (!kept && ai.noModel('llm'))) {
    say(t('Download a model in Settings → Notes & AI'))
    const open = el('button', 'btn btn--primary', t('Open Settings'))
    open.type = 'button'
    open.addEventListener(
      'click',
      safely(() => events.emit('open-settings', { tab: 'notes' }))
    )
    box.append(open)
    return box
  }
  if (state?.phase === 'error') {
    say(t('Couldn’t add the points: {error}', { error: t(state.error) }))
  } else if (!kept) {
    say(
      t(
        'The AI on this computer can add points from the transcript under each of your lines. Nothing leaves this computer.'
      )
    )
  } else if (!fresh) {
    say(t('Your notes changed after the AI read them.'))
  }
  const again = kept && state?.phase !== 'error'
  const go = el(
    'button',
    'btn' + (again && fresh ? ' btn--quiet' : ' btn--primary') + ' my-notes-view__expand'
  )
  go.type = 'button'
  go.append(
    icon('sparkle'),
    document.createTextNode(
      state?.phase === 'error' ? t('Try again') : again ? t('Redo') : t('Expand with AI')
    )
  )
  go.addEventListener(
    'click',
    safely(() => expand(roomId, callId, notes, mine, render))
  )
  box.append(go)
  return box
}

async function expand(roomId, callId, notes, mine, render) {
  if (jobs.get(callId)?.phase === 'writing') return
  const state = { phase: 'writing', error: '' }
  jobs.set(callId, state)
  render()
  try {
    const spoken = notes.segments.filter((segment) => segment.text)
    const transcript = spoken.map((segment) => ({
      name: segment.name || nameOf(roomId, segment.key),
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.text
    }))
    const people = [
      ...new Set([...notes.people.map((p) => p.key), ...spoken.map((s) => s.key)])
    ].map((key) => nameOf(roomId, key))
    const job = afterCall.expandMine(
      roomId,
      callId,
      mine.lines,
      transcript,
      people,
      (percentage, counts) => {
        Object.assign(state, counts)
        render()
      }
    )
    await job.promise
    jobs.delete(callId)
  } catch (err) {
    if (err?.noModel) jobs.set(callId, { phase: 'no-model' })
    else if (err?.cancelled) jobs.delete(callId)
    else {
      report(err)
      jobs.set(callId, {
        phase: 'error',
        error: err?.message || 'Something went wrong. Try again.'
      })
    }
  } finally {
    render()
  }
}
