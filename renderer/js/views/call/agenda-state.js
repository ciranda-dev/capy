// The agenda of each call as the room keeps it, and the votes to move on. An item that runs over
// its minutes says so to everyone ("Standup: 10 min over") with a "Move on" vote. A vote is part
// of each person's call state (like a raised hand), it counts for the item and the stint of it
// that is on, and when more than half of the people in the call have voted, every device in the
// call writes the same move (a little apart, so mostly one does, and two writing it are the same
// state). The agenda can also be ended with items left: the ones nobody got to are listed, go in
// the call's notes and the recap, and can be put on the next meeting.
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

export const states = new Map() // call id -> { roomId, callId, meeting, agenda } as the worker sends it
export const people = new Map() // call id -> the people in the call, as `call` events send them
export const cards = new Map() // call id -> its "Last time" card, kept so it isn't asked for again
const listeners = new Set()
const pending = new Map() // call id -> the timer of a move this device is about to write
const JITTER = 400 // ms: devices that all see the vote pass write the move at slightly different times
// An item's `since` is on the clock of the device that moved the agenda, and two
// computers' clocks can be minutes apart. So the time on an item is read on this device's clock
// only: from when this device saw the move (it moved it, or the move came while it was in the
// call; the room's replication adds at most a moment). One that was already on when this device
// joined has nothing on this clock to read it from, so it shows as approximate: whole minutes,
// "about", never seconds. call id -> { since, local, exact }
const clocks = new Map()

// The meeting a call is, as far as this tab reads it: text where text is drawn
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

// What a peer's app sent comes in cleaned (agenda-model.js cleanAgenda): everything below draws
// an agenda of the right shape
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

// Who is in each call, with their votes to move on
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

// fn(callId) when a call's agenda or the votes on it changed
export function onAgenda(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function agendaOf(callId) {
  return states.get(callId) || null
}

// The meeting the call is: { id, occurrence, title, … } or null
export function meetingOfCall(callId) {
  return states.get(callId)?.meeting || null
}

// Where this device's clock is for the stint that is on: the agenda's own `since`, from this
// device's moment of seeing it, less how long the stint had run when the record was signed (its
// `at` less its `since`: two times of the writer's one clock). `live`: an agenda of this call was
// here already, so this one came as it was moved (or was written by this identity, on its own
// clock)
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

// Now, on the agenda's clock: this device's own, moved to where the agenda's `since` is
export function nowOf(callId) {
  const clock = clocks.get(callId)
  return clock ? Date.now() - clock.local + clock.since : Date.now()
}

// Whether the item on started before this device could see it: its time is approximate
export function approximate(callId) {
  return clocks.get(callId)?.exact === false
}

// ---- Votes to move on

function voteSignature(callId) {
  const state = states.get(callId)
  const list = people.get(callId) || []
  const tally = tallyOf(state?.agenda, list)
  return JSON.stringify([tally.voters.sort(), tally.total, tally.needed])
}

function iAm(callId) {
  return (people.get(callId) || []).some((person) => person.me)
}

// A vote of mine that is for an item that was left, or another stint of it, is taken back
function tidyVote(callId) {
  const state = states.get(callId)
  const mine = (people.get(callId) || []).find((person) => person.me)
  if (!state || !mine?.moveOn) return
  const vote = voteFor(state.agenda)
  if (vote && mine.moveOn.item === vote.item && mine.moveOn.since === vote.since) return
  bus.send('move-on', { roomId: state.roomId, vote: null })
}

// When more than half of the people in the call voted to move on from the item that is on, this
// device writes the move, after a short wait of its own: the first record in the room's log wins
// and the others, if they were written anyway, say the same thing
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

// Opens the schedule dialog for the next one with this agenda, what was left added at the end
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

// Adds what last time left over to this agenda: anyone in the call can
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

// ---- Moving the agenda along: the whole state goes to the room, signed

export function save({ roomId, callId }, given) {
  // Shown at once; the room's record follows. Only rows the room takes go (sendable): one that
  // came broken from a peer is dropped here, never sent for the room to refuse
  const agenda = sendable(given)
  const current = states.get(callId)
  // This device moved it: its time reads from now, on this clock (the `since` it wrote is on the
  // agenda's clock, nowOf)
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

// Who `key` is, always something that can be named: a lookup that fails gives a nameless face
export function personOf(who, key) {
  const person = attempt(() => who(key), null)
  if (person && typeof person === 'object') return person
  return { key: textOf(key, 8), name: '', tag: textOf(key, 8), look: 0, me: false }
}

export function nameOf(person) {
  return textOf(person.name, 120) || '#' + textOf(person.tag, 20)
}
