// A task's details as words or a link: the day it's due, who it's for and the call it came from.
import * as events from '../../events.js'
import { getMe } from '../../me.js'
import { t, lang } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { clock } from '../call/insights.js'
import { h } from './dom.js'
import { nameOf } from './state.js'
import { attempt, numberOf, safely, textOf } from '../../safe.js'
import { meetingOf } from '../schedule/state.js'

export function shortDay(ms) {
  if (!Number.isFinite(ms)) return ''
  return new Date(ms).toLocaleDateString(lang, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  })
}

// The call it came from, to open that call's notes; a standup's check-in made it before the call
export function fromLink(room, task) {
  const callId = typeof task.callId === 'string' ? task.callId : ''
  const meetingId = typeof task.meetingId === 'string' ? task.meetingId : ''
  if (!callId && /@\d{4}-\d{2}-\d{2}$/.test(meetingId)) {
    const [y, m, d] = meetingId.slice(-10).split('-').map(Number)
    const day = new Date(y, m - 1, d).toLocaleDateString(lang, { month: 'short', day: 'numeric' })
    return h(
      'span',
      { class: 'task__from task__from--static' },
      t('From the {day} check-in', { day })
    )
  }
  if (!callId) return null
  const day = new Date(Number(callId.slice(0, 15))).toLocaleDateString(lang, {
    month: 'short',
    day: 'numeric'
  })
  // Marked in the call with the Task button: it opens the notes at that moment
  const marked = Number.isFinite(task.momentMs) && task.momentMs >= 0
  const link = h(
    'button',
    {
      type: 'button',
      class: 'task__from',
      title: marked ? t('Open the notes at this moment') : t('Open the notes of that call')
    },
    marked
      ? t('From the {day} call, at {time}', { day, time: clock(task.momentMs) })
      : t('From the {day} call', { day })
  )
  link.addEventListener(
    'click',
    safely(() =>
      events.emit(
        'open-notes',
        marked
          ? {
              roomId: room.id,
              callId: task.callId,
              tab: 'transcript',
              at: task.momentMs,
              mark: task.id
            }
          : { roomId: room.id, callId: task.callId, tab: 'minutes' }
      )
    )
  )
  return link
}

// Who it's for and when it's due, as words (the list's own chips are the ones to change them)
export function plainMeta(room, task) {
  const out = []
  const owner = typeof task.owner === 'string' ? task.owner : ''
  if (owner) {
    const me = getMe()
    const name =
      owner === me?.key ? t('You') : room.members.get(owner) ? nameOf(room, owner) : owner
    out.push(h('span', { class: 'task-dupe__meta' }, icon('user'), textOf(name, 200)))
  }
  const dueAt = numberOf(task.dueAt, 0)
  const due = dueAt ? shortDay(dueAt) : textOf(task.due, 100)
  if (due) out.push(h('span', { class: 'task-dupe__meta' }, icon('due'), due))
  return out
}

// Who it's for by name (yours too: a file has no "You"), or the name as said in the call
export function ownerWords(room, task) {
  const owner = typeof task.owner === 'string' ? task.owner : ''
  if (!owner) return ''
  const me = getMe()
  if (me && owner === me.key) return textOf(me.name, 200) || nameOf(room, owner)
  return room.members.get(owner) ? nameOf(room, owner) : textOf(owner, 200)
}

// Where it came from: typed in the room, a call (a scheduled meeting's, by its title), or a
// standup's check-in before its call
export function fromOf(room, task) {
  const callId = typeof task.callId === 'string' ? task.callId : ''
  const meetingId = typeof task.meetingId === 'string' ? task.meetingId : ''
  const occurrence = /@(\d{4})-(\d{2})-(\d{2})$/.exec(meetingId)
  const meeting = meetingId
    ? attempt(() => meetingOf(room.id, meetingId.split('@')[0]), null)
    : null
  const title = meeting
    ? textOf(meeting.changes?.[occurrence?.[0].slice(1)]?.title ?? meeting.title, 200)
    : ''
  if (!callId && occurrence) {
    const [, y, m, d] = occurrence.map(Number)
    return { kind: 'checkin', title, day: new Date(y, m - 1, d).getTime() }
  }
  if (!callId) return { kind: 'room' }
  const day = numberOf(Number(callId.slice(0, 15)), 0)
  return title ? { kind: 'meeting', title, day } : { kind: 'call', day }
}
