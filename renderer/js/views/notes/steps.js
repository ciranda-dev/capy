import { t } from '../../i18n.js'
import { attempt } from '../../safe.js'
import { icon } from '../../ui/icons.js'
import * as afterCall from '../../after-call.js'
import { ROWS, ROW_STEP, shareOf, settled } from '../call/after-plan.js'
import { el } from './state.js'

export function preparingCard(roomId, callId, after) {
  const card = el('section', 'notes-preparing notes-steps')
  card.setAttribute('aria-label', t('What this computer prepares'))
  const head = el('div', 'notes-steps__head')
  const badge = el('span', 'follow-ai')
  badge.append(icon('sparkle'), document.createTextNode(t('AI on this computer')))
  const busy = !settled(after.rows)
  const state = el(
    'span',
    'notes-steps__state',
    after.step === 'waiting'
      ? afterCall.inACall()
        ? t('Prepared once you are out of calls')
        : t('Waiting its turn')
      : busy
        ? t('Preparing your notes')
        : t('Prepared on this computer')
  )
  state.setAttribute('role', 'status')
  head.append(badge, state)
  const list = el('ul', 'notes-steps__list')
  for (const name of ROWS) {
    if (name === 'mynotes' && (after.rows.mynotes?.state ?? 'none') === 'none') continue
    const row = attempt(() => stepRow(roomId, callId, name, after.rows[name]), null)
    if (row) list.append(row)
  }
  card.append(head, list)
  return card
}

const ROW_NAMES = {
  minutes: () => t('Minutes'),
  findings: () => t('Decisions and tasks'),
  questions: () => t('Open questions'),
  chapters: () => t('Chapters'),
  mynotes: () => t('My notes')
}

function stepRow(roomId, callId, name, row) {
  const state = row?.state || 'waiting'
  const item = el('li', 'notes-step is-' + state)
  item.dataset.row = name
  const mark = el('span', 'notes-step__mark')
  mark.setAttribute('aria-hidden', 'true')
  if (state === 'done') mark.append(icon('check'))
  else if (state === 'failed') mark.append(icon('alert'))
  else mark.append(el('i', 'notes-step__dot'))
  const status = el('span', 'notes-step__status', stepStatus(name, row || { state }))
  item.append(mark, el('span', 'notes-step__name', ROW_NAMES[name]()), status)
  if (state === 'failed') {
    const again = el('button', 'btn btn--sm notes-step__retry', t('Try again'))
    again.type = 'button'
    again.addEventListener('click', () => afterCall.retry(roomId, callId, ROW_STEP[name]))
    item.append(again)
  }
  const bar = el('span', 'notes-step__bar')
  if (state === 'running') {
    const share = shareOf(row)
    const fill = el('i', 'notes-step__fill' + (share === null ? ' is-busy' : ''))
    if (share !== null) {
      fill.style.width = Math.round(share * 100) + '%'
      bar.setAttribute('role', 'progressbar')
      bar.setAttribute('aria-valuemin', '0')
      bar.setAttribute('aria-valuemax', String(row.total))
      bar.setAttribute('aria-valuenow', String(row.done))
      bar.setAttribute('aria-label', ROW_NAMES[name]())
    }
    bar.append(fill)
  } else if (state === 'failed') {
    bar.classList.add('is-said')
    bar.textContent = t(row.error || 'Something went wrong. Try again.')
  }
  item.append(bar)
  return item
}

function stepStatus(name, row) {
  const counted = shareOf(row) !== null
  if (row.state === 'running') {
    if (!counted) return name === 'findings' || name === 'questions' ? t('Reading…') : t('Writing…')
    const counts = { done: row.done, total: row.total }
    return name === 'minutes' || name === 'mynotes'
      ? t('Writing · {done} of {total} steps', counts)
      : name === 'chapters'
        ? t('Writing · {done} of {total} parts', counts)
        : t('Reading · {done} of {total} parts', counts)
  }
  if (row.state === 'done') {
    if (name === 'findings') {
      const decisions = row.decisions || 0
      const tasks = row.tasks || 0
      if (decisions === 0 && tasks === 0) return t('Nothing found')
      return [
        decisions === 1 ? t('1 decision') : t('{count} decisions', { count: decisions }),
        tasks === 1 ? t('1 task') : t('{count} tasks', { count: tasks })
      ].join(' · ')
    }
    if (name === 'questions' || name === 'mynotes') {
      const count = row.count || 0
      return count === 0 ? t('Nothing found') : t('{count} found', { count })
    }
    if (name === 'chapters') {
      const count = row.count || 0
      return count === 1 ? t('1 chapter') : t('{count} chapters', { count })
    }
    return t('Done')
  }
  if (row.state === 'failed') return t('Couldn’t finish')
  if (row.state === 'skipped') return t('Didn’t run')
  if (row.state === 'off') return t('Off in Settings')
  return t('Waiting')
}

export function preparedError(roomId, callId, error) {
  const card = el('div', 'notes-preparing notes-preparing--error')
  card.setAttribute('role', 'alert')
  card.append(
    el(
      'p',
      'notes-progress__text',
      t('Couldn’t prepare all of your notes: {error}', { error: t(error) })
    )
  )
  const again = el('button', 'btn btn--quiet notes-preparing__retry')
  again.type = 'button'
  again.append(icon('sparkle'), document.createTextNode(t('Try again')))
  again.addEventListener('click', () => afterCall.retry(roomId, callId))
  card.append(again)
  return card
}
