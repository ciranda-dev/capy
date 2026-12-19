import * as bus from '../../bus.js'
import { scheduleNext, weekAfter } from './next-meeting.js'
import { meetingOf as scheduled } from '../schedule/state.js'
import {
  undiscussed,
  voteFor,
  tallyOf,
  movedOn,
  added,
  cleanAgenda,
  sendable
} from './agenda-model.js'
import { getMe } from '../../me.js'
import { attempt, each, listOf, numberOf, report, safely, textOf } from '../../safe.js'

export const states = new Map()
export const people = new Map()
export const cards = new Map()
const listeners = new Set()
const pending = new Map()
const JITTER = 400
// read on this device's clock only: two computers' clocks can be minutes apart
const clocks = new Map()

function cleanMeeting(raw) {
  if (!raw || typeof raw !== 'object') return null
  return {
    ...raw,
    id: textOf(raw.id, 200),
    title: textOf(raw.title, 300),
    date: textOf(raw.date, 40),
    template: textOf(raw.template, 40),
    minutes: numberOf(raw.minutes, 0)
  }
}

bus.on(
  'agenda',
  safely((message) => {
    if (typeof message.callId !== 'string' || !message.callId) return
    const agenda = cleanAgenda(message.agenda)
    noteClock(message.callId, agenda, states.has(message.callId))
    states.set(message.callId, {
      roomId: message.roomId,
      callId: message.callId,
      meeting: attempt(() => cleanMeeting(message.meeting), null),
      agenda
    })
    attempt(() => tidyVote(message.callId))
    attempt(() => consider(message.callId))
    attempt(() => cards.get(message.callId)?.redraw())
    for (const fn of listeners) attempt(() => fn(message.callId))
  })
)

bus.on(
  'call',
  safely(({ callId = null, people: list = [] }) => {
    if (!callId) return
    const before = voteSignature(callId)
    people.set(
      callId,
      listOf(list).filter((person) => person && typeof person === 'object')
    )
    consider(callId)
    if (voteSignature(callId) !== before) {
      for (const fn of listeners) attempt(() => fn(callId))
    }
  })
)

export function onAgenda(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function agendaOf(callId) {
  return states.get(callId) || null
}

export function meetingOfCall(callId) {
  return states.get(callId)?.meeting || null
}

function noteClock(callId, agenda, live) {
  if (!agenda || agenda.current < 0) return clocks.delete(callId)
  const known = clocks.get(callId)
  if (known && known.since === agenda.since) return
  const mine = agenda.by !== null && agenda.by === getMe()?.key
  const exact = live || mine
  const ran = Math.max(0, numberOf((agenda.at || agenda.since) - agenda.since, 0))
  clocks.set(callId, {
    since: agenda.since,
    local: exact && !mine ? Date.now() - ran : agenda.since,
    exact
  })
}

export function nowOf(callId) {
  const clock = clocks.get(callId)
  return clock ? Date.now() - clock.local + clock.since : Date.now()
}

export function approximate(callId) {
  return clocks.get(callId)?.exact === false
}

function voteSignature(callId) {
  const state = states.get(callId)
  const list = people.get(callId) || []
  const tally = tallyOf(state?.agenda, list)
  return JSON.stringify([tally.voters.sort(), tally.total, tally.needed])
}

function iAm(callId) {
  return (people.get(callId) || []).some((person) => person.me)
}

function tidyVote(callId) {
  const state = states.get(callId)
  const mine = (people.get(callId) || []).find((person) => person.me)
  if (!state || !mine?.moveOn) return
  const vote = voteFor(state.agenda)
  if (vote && mine.moveOn.item === vote.item && mine.moveOn.since === vote.since) return
  bus.send('move-on', { roomId: state.roomId, vote: null })
}

function consider(callId) {
  const state = states.get(callId)
  if (!state?.agenda || !iAm(callId)) return
  const tally = tallyOf(state.agenda, people.get(callId) || [])
  const stint = voteFor(state.agenda)
  if (!tally.reached || !stint) {
    clearTimeout(pending.get(callId))
    pending.delete(callId)
    return
  }
  if (pending.has(callId)) return
  const timer = setTimeout(
    safely(() => {
      pending.delete(callId)
      const now = states.get(callId)
      if (!now?.agenda || !iAm(callId)) return
      const again = voteFor(now.agenda)
      const still = tallyOf(now.agenda, people.get(callId) || [])
      if (!again || again.item !== stint.item || again.since !== stint.since || !still.reached) {
        return
      }
      save({ roomId: now.roomId, callId }, movedOn(now.agenda, nowOf(callId)))
    }),
    Math.floor(Math.random() * JITTER)
  )
  pending.set(callId, timer)
}

export function vote(ctx, agenda) {
  const list = people.get(ctx.callId) || []
  const mine = list.find((person) => person.me)
  const stint = voteFor(agenda)
  if (!stint) return
  const voted = mine?.moveOn?.item === stint.item && mine?.moveOn?.since === stint.since
  bus.send('move-on', { roomId: ctx.roomId, vote: voted ? null : stint })
}

export function scheduleFrom(args, left = null) {
  try {
    openSchedule(args, left)
  } catch (err) {
    report(err)
  }
}

function openSchedule({ roomId, callId, who }, left) {
  const state = states.get(callId)
  if (!state) return
  const meeting = state.meeting
  const items = state.agenda?.items || []
  const rest = left || undiscussed(state.agenda)
  const wasThere = new Set(rest.map((item) => item.id))
  const agenda = [...items.filter((item) => !wasThere.has(item.id)), ...rest]
    .filter((item, i, all) => all.findIndex((other) => other.title === item.title) === i)
    .slice(0, 30)
  const data = scheduled(roomId, meeting?.id)
  const names = each(people.get(callId), (person) => nameOf(personOf(who, person.key)))
  scheduleNext(roomId, {
    title: meeting?.title || '',
    minutes: meeting?.minutes || undefined,
    template: data?.template,
    date: weekAfter(meeting?.date) || undefined,
    time: data?.time,
    tz: data?.tz,
    agenda,
    people: names
  })
}

export function addLeft(ctx, items) {
  const state = states.get(ctx.callId)
  let agenda = state?.agenda || null
  const lower = (item) => textOf(item?.title, 300).trim().toLowerCase()
  const taken = new Set((agenda?.items || []).map(lower))
  for (const item of listOf(items).filter((entry) => lower(entry) && !taken.has(lower(entry)))) {
    const next = added(agenda, {
      id: Math.random().toString(36).slice(2, 10),
      title: textOf(item.title, 300),
      minutes: numberOf(item.minutes, 0) || 5,
      owner: null,
      notes: '',
      done: false,
      spent: 0
    })
    if (next) agenda = next
  }
  if (agenda && agenda !== state?.agenda) save(ctx, agenda)
}

export function save({ roomId, callId }, given) {
  const agenda = sendable(given)
  const current = states.get(callId)
  if (agenda.current >= 0) {
    clocks.set(callId, { since: agenda.since, local: Date.now(), exact: true })
  } else clocks.delete(callId)
  states.set(callId, {
    roomId,
    callId,
    meeting: current?.meeting || null,
    agenda: { ...agenda, by: null, at: Date.now() }
  })
  tidyVote(callId)
  for (const fn of listeners) fn(callId)
  bus.send('set-agenda', { roomId, callId, agenda })
}

export function personOf(who, key) {
  const person = attempt(() => who(key), null)
  if (person && typeof person === 'object') return person
  return { key: textOf(key, 8), name: '', tag: textOf(key, 8), look: 0, me: false }
}

export function nameOf(person) {
  return textOf(person.name, 120) || '#' + textOf(person.tag, 20)
}
