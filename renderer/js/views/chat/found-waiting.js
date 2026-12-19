// What the AI found in this room's calls and waits on this computer for a click (16j), said above
// the Decisions and Tasks panels' lists, so an empty panel never hides it: "2 decisions the AI
// found are waiting · Review", Review opening the call's notes where they are (the recap card's
// Review). The suggestions are this device's (js/found.js): nobody else sees them, and nothing is
// in the room until someone adds one.
import * as events from '../../events.js'
import * as found from '../../found.js'
import * as afterCall from '../../after-call.js'
import { shareOf } from '../call/after-plan.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { h } from './dom.js'
import { safely } from '../../safe.js'

// The line for one kind ('decision' or 'task') in a room, or null when nothing of it waits.
// known(callId) → what the room has of that call already ({ marks, tasks }), not counted
export function waitingLine(room, kind, known) {
  if (!room || room.secure) return null
  const calls = found
    .waitingIn(room.id, known)
    .filter((entry) => (kind === 'decision' ? entry.decisions : entry.tasks) > 0)
  if (calls.length === 0) return null
  const count = calls.reduce(
    (sum, entry) => sum + (kind === 'decision' ? entry.decisions : entry.tasks),
    0
  )
  const text =
    kind === 'decision'
      ? count === 1
        ? t('1 decision the AI found is waiting')
        : t('{count} decisions the AI found are waiting', { count })
      : count === 1
        ? t('1 task the AI found is waiting')
        : t('{count} tasks the AI found are waiting', { count })
  // the newest call first: once its own are dealt with, the next one's show
  const review = h(
    'button',
    { type: 'button', class: 'btn btn--sm found-waiting__review' },
    t('Review')
  )
  review.addEventListener(
    'click',
    safely(() =>
      events.emit('open-notes', {
        roomId: room.id,
        callId: calls[0].callId,
        tab: 'minutes',
        section: 'found'
      })
    )
  )
  return h(
    'p',
    { class: 'found-waiting', role: 'status' },
    h('span', { class: 'follow-ai' }, icon('sparkle'), t('AI on this computer')),
    h('span', { class: 'found-waiting__text' }, text),
    review
  )
}

// 16g: while this computer still looks for decisions and tasks in one of the room's calls (by
// itself, after it), the same line above both panels says so, where the results will land: once
// you are out of calls, or the parts of the call it has read of all it has (a bar that fills with
// that count, and claims no share when there is nothing to count), so nobody wonders if it ran
export function preparingLine(room) {
  if (!room || room.secure) return null
  const runs = afterCall.preparingIn(room.id, 'findings')
  if (runs.length === 0) return null
  const { row } = runs[0]
  const share = shareOf(row)
  const text =
    row.state === 'waiting'
      ? afterCall.inACall()
        ? t(
            'The AI on this computer looks for decisions and tasks in the call once you are out of calls.'
          )
        : t('The AI on this computer looks for decisions and tasks in the call next.')
      : share !== null
        ? t('Looking for decisions and tasks in the call · {done} of {total} parts', {
            done: row.done,
            total: row.total
          })
        : t('Looking for decisions and tasks in the call…')
  const bar = h('span', { class: 'notes-step__bar' })
  if (row.state === 'running') {
    const fill = h('i', { class: 'notes-step__fill' + (share === null ? ' is-busy' : '') })
    if (share !== null) fill.style.width = Math.round(share * 100) + '%'
    bar.append(fill)
  }
  return h(
    'div',
    { class: 'found-waiting found-waiting--preparing', role: 'status' },
    h('span', { class: 'follow-ai' }, icon('sparkle'), t('AI on this computer')),
    h('span', { class: 'found-waiting__text' }, text),
    bar
  )
}

// fn() whenever what this computer prepares changed: the panels draw their line again
export function onPreparing(fn) {
  return afterCall.onChange(safely(() => fn()))
}
