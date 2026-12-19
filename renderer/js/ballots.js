// What the window knows of a room's polls, its find-a-time proposals and who approved its calls' minutes, as the worker works them out from the signed records (capy-worker's votes.js): 'room-polls' (a poll's counts, who voted for what, your vote, its close), 'proposals' (each proposal, its answers, the time picked) and 'approvals' (by call). Votes are open and named: everyone in the room, now and later, sees who voted for what. Open counts are the votes that reached this device; a close lists exactly the votes it counts, the same on every device.
//
// No clock closes anything: a poll's close time is a reminder. The one thing this window does by itself is the timed close the poll's author asked for: the first time it is open after that time (the author's window, poll still open, worker says they may close it), it writes the close, as a click on Close poll does.
// Nothing of this exists in a secure room.
import * as bus from './bus.js'
import { t } from './i18n.js'
import { onMe } from './me.js'
import { toast } from './ui/toast.js'
import { listOf } from './safe.js'
import { rooms } from './views/chat/state.js'

const HEX = /^[0-9a-f]{64}$/
const LEVELS = ['no', 'if-needed', 'yes'] // a proposal's answers, as the worker numbers them
const BUSY_MS = 8000 // how long a vote waits for the room's word before its row lets go
const CHECK_EVERY = 15 * 1000 // how often a poll whose time came is looked at again

const polls = new Map() // room id -> Map(message id -> a poll's state)
const proposals = new Map() // room id -> [proposal], oldest first
const approvals = new Map() // room id -> { call id: { digest, by, earlier } }
const asked = new Set() // rooms this window asked for their state
const pending = new Map() // `${room}\n${message}` -> when a vote of yours went, until it lands
const closed = new Set() // `${room}\n${message}`: the timed closes this window wrote
const listeners = new Set()
let manualClose = 0 // when a Close poll was last clicked here, so its refusal is said
let mounted = false

// fn({ roomId, kind }) whenever a room's polls ('polls'), proposals ('proposals') or approvals
// ('approvals') changed, or a vote of yours went or landed ('pending')
export function onBallots(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function changed(roomId, kind) {
  for (const fn of [...listeners]) {
    try {
      fn({ roomId, kind })
    } catch (err) {
      globalThis.reportError?.(err)
    }
  }
}

export function mountBallots() {
  if (mounted) return
  mounted = true
  bus.on('room-polls', ({ roomId, polls: sent }) => {
    if (typeof roomId !== 'string') return
    const map = new Map()
    for (const [id, raw] of Object.entries(objectOf(sent))) {
      const state = pollStateOf(raw)
      if (state) map.set(id, state)
    }
    // a vote that landed lets its row go
    for (const id of map.keys()) pending.delete(roomId + '\n' + id)
    polls.set(roomId, map)
    changed(roomId, 'polls')
    timedCloses(roomId)
  })
  bus.on('proposals', ({ roomId, proposals: sent }) => {
    if (typeof roomId !== 'string') return
    proposals.set(roomId, listOf(sent).map(proposalOf).filter(Boolean))
    changed(roomId, 'proposals')
  })
  bus.on('approvals', ({ roomId, approvals: sent }) => {
    if (typeof roomId !== 'string') return
    const out = {}
    for (const [callId, raw] of Object.entries(objectOf(sent))) {
      const view = approvalOf(raw)
      if (view) out[callId] = view
    }
    approvals.set(roomId, out)
    changed(roomId, 'approvals')
  })
  // The rooms on the list: each one's proposals (Upcoming lists the open ones of every room) and, once its first messages are here, its polls and approvals. A window opened again finds the worker running, which doesn't push what it sent before, so this window asks once
  bus.on('rooms', ({ rooms: list }) => {
    for (const item of listOf(list)) {
      if (!item || typeof item.id !== 'string' || item.secure) continue
      if (asked.has('p\n' + item.id)) continue
      asked.add('p\n' + item.id)
      bus.send('get-proposals', { roomId: item.id })
    }
  })
  bus.on('messages', ({ roomId }) => {
    if (typeof roomId !== 'string' || asked.has('m\n' + roomId) || isSecure(roomId)) return
    asked.add('m\n' + roomId)
    bus.send('get-room-polls', { roomId })
    bus.send('get-approvals', { roomId })
  })
  bus.on('room-left', ({ roomId }) => forget(roomId))
  bus.on('room-erased', ({ roomId }) => forget(roomId))
  bus.on('error', ({ request, message }) => {
    const said = typeof message === 'string' ? t(message.slice(0, 300)) : ''
    if (request === 'vote-room-poll' || request === 'answer-times') {
      pending.clear()
      for (const roomId of polls.keys()) changed(roomId, 'pending')
      toast(said || t("Couldn't vote. Try again."))
    }
    // a timed close another device wrote first says nothing; a click does
    if (request === 'close-room-poll' && Date.now() - manualClose < 10000) {
      toast(said || t("Couldn't close the poll. Try again."))
    }
    if (request === 'cancel-proposal') toast(said || t("Couldn't cancel the proposal. Try again."))
  })
  onMe((me) => {
    if (me !== false) return
    polls.clear()
    proposals.clear()
    approvals.clear()
    asked.clear()
    pending.clear()
    closed.clear()
  })
  const timer = setInterval(() => {
    for (const roomId of polls.keys()) timedCloses(roomId)
  }, CHECK_EVERY)
  timer.unref?.()
}

function forget(roomId) {
  polls.delete(roomId)
  proposals.delete(roomId)
  approvals.delete(roomId)
  for (const key of [...asked]) if (key.endsWith('\n' + roomId)) asked.delete(key)
}

// A room opened: what it holds is asked for again (a page of older messages brings older polls,
// and the worker pushes those as they change)
export function askBallots(roomId) {
  if (typeof roomId !== 'string' || isSecure(roomId)) return
  bus.send('get-room-polls', { roomId })
  bus.send('get-proposals', { roomId })
  bus.send('get-approvals', { roomId })
}

function isSecure(roomId) {
  return !!rooms.get(roomId)?.secure
}

export function pollState(roomId, messageId) {
  return polls.get(roomId)?.get(messageId) || null
}

// Your vote on a poll: the options' indexes, [] to take it back. The counts move when the worker
// applied it (at once on this device); meanwhile the poll's rows say they are busy
export function vote(roomId, messageId, choices) {
  pending.set(roomId + '\n' + messageId, Date.now())
  changed(roomId, 'pending')
  bus.send('vote-room-poll', { roomId, messageId, choices })
  setTimeout(() => {
    const at = pending.get(roomId + '\n' + messageId)
    if (at && Date.now() - at >= BUSY_MS) {
      pending.delete(roomId + '\n' + messageId)
      changed(roomId, 'pending')
    }
  }, BUSY_MS + 50)
}

export function isPending(roomId, messageId) {
  return pending.has(roomId + '\n' + messageId)
}

// Its author, the room's owner or an admin closes a poll: the close lists the votes that reached
// this device, and from then on every device counts those
export function closePoll(roomId, messageId) {
  manualClose = Date.now()
  bus.send('close-room-poll', { roomId, messageId })
}

// Past its close time, the author's window writes the close the first time it is open (once:
// another device of theirs may have written it first, which the worker then refuses quietly)
function timedCloses(roomId) {
  const room = rooms.get(roomId)
  const map = polls.get(roomId)
  if (!room || room.secure || !map) return
  const now = Date.now()
  for (const [id, state] of map) {
    if (state.closed || !state.mayClose || closed.has(roomId + '\n' + id)) continue
    const message = room.history.find((item) => item.id === id)
    const closesAt = message?.poll?.closesAt
    if (!message?.mine || !Number.isFinite(closesAt) || closesAt <= 0 || closesAt > now) continue
    closed.add(roomId + '\n' + id)
    bus.send('close-room-poll', { roomId, messageId: id })
  }
}

export function roomProposals(roomId) {
  return proposals.get(roomId) || []
}

export function proposalById(roomId, id) {
  return roomProposals(roomId).find((proposal) => proposal.id === id) || null
}

// The open proposals of every room, oldest first: [{ roomId, proposal }]
export function openProposals() {
  const out = []
  for (const [roomId, list] of proposals) {
    if (isSecure(roomId)) continue
    for (const proposal of list) {
      if (!proposal.answers.closed) out.push({ roomId, proposal })
    }
  }
  return out.sort((a, b) => a.proposal.at - b.proposal.at)
}

// Your answers to a proposal's times, one per time (0 no, 1 if needed, 2 yes), or [] to take them
// back
export function answerTimes(roomId, proposalId, levels) {
  const answers = levels.map((level) => LEVELS[level])
  bus.send('answer-times', { roomId, proposalId, answers })
}

export function cancelProposal(roomId, proposalId) {
  bus.send('cancel-proposal', { roomId, proposalId })
}

// Who approved a call's minutes as the room has them now ({ digest, by, earlier }), or null
export function callApprovals(roomId, callId) {
  return approvals.get(roomId)?.[callId] || null
}

function objectOf(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function keys(list) {
  return listOf(list).filter((key) => typeof key === 'string' && HEX.test(key))
}

function closeOf(raw) {
  if (!raw || typeof raw !== 'object') return null
  return {
    by: typeof raw.by === 'string' && HEX.test(raw.by) ? raw.by : null,
    at: Number.isFinite(raw.at) ? raw.at : 0,
    counted: count(raw.counted),
    yours: raw.yours === true ? true : raw.yours === false ? false : null
  }
}

// { counts, voters, voted, missing, everyone, mine, closed, mayClose }, or null
export function pollStateOf(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.counts)) return null
  const counts = raw.counts.map(count)
  const voters = counts.map((_, i) => keys(listOf(raw.voters)[i]))
  return {
    counts,
    voters,
    voted: count(raw.voted),
    missing: count(raw.missing),
    everyone: raw.everyone === true,
    mine: Array.isArray(raw.mine)
      ? raw.mine.filter((n) => Number.isSafeInteger(n) && n >= 0)
      : null,
    closed: closeOf(raw.closed),
    mayClose: raw.mayClose === true
  }
}

// A proposal as the window draws it, or null
export function proposalOf(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null
  const slots = listOf(raw.slots).filter(
    (slot) =>
      slot &&
      typeof slot.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(slot.date) &&
      typeof slot.time === 'string' &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time)
  )
  if (slots.length === 0) return null
  const answers = objectOf(raw.answers)
  // [no, if needed, yes] of one time
  const levels = (row) => [0, 1, 2].map((level) => (Array.isArray(row) ? row[level] : undefined))
  return {
    id: raw.id,
    organizer: typeof raw.organizer === 'string' && HEX.test(raw.organizer) ? raw.organizer : '',
    at: Number.isFinite(raw.at) ? raw.at : 0,
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    tz: typeof raw.tz === 'string' && raw.tz ? raw.tz : 'UTC',
    minutes: Number.isFinite(raw.minutes) && raw.minutes > 0 ? raw.minutes : 30,
    agenda: listOf(raw.agenda).filter((item) => item && typeof item === 'object'),
    template: typeof raw.template === 'string' ? raw.template : 'meeting',
    slots: slots.map(({ date, time }) => ({ date, time })),
    answers: {
      counts: slots.map((_, i) => levels(listOf(answers.counts)[i]).map(count)),
      voters: slots.map((_, i) => levels(listOf(answers.voters)[i]).map(keys)),
      voted: count(answers.voted),
      missing: count(answers.missing),
      everyone: answers.everyone === true,
      mine: Array.isArray(answers.mine)
        ? slots.map((_, i) => {
            const level = answers.mine[i]
            return Number.isSafeInteger(level) && level >= 0 && level <= 2 ? level : 0
          })
        : null,
      closed: closeOf(answers.closed)
    },
    picked:
      Number.isSafeInteger(raw.picked) && raw.picked >= 0 && raw.picked < slots.length
        ? raw.picked
        : null,
    mayPick: raw.mayPick === true,
    mayCancel: raw.mayCancel === true
  }
}

// { digest, by, earlier }, or null
export function approvalOf(raw) {
  if (!raw || typeof raw !== 'object') return null
  return {
    digest: typeof raw.digest === 'string' && /^[0-9a-f]{64}$/.test(raw.digest) ? raw.digest : '',
    by: keys(raw.by),
    earlier: keys(raw.earlier)
  }
}
