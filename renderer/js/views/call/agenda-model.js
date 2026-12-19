// The pure side of the call's agenda: what an item has left, when it runs over, who voted to move on and whether
// that is enough, and the state each move leads to. No imports, so the tests read it as a script (test/agenda.js).
// Every device works these out from the same record and votes, so they land on the same answer and nobody runs the
// agenda.

// The agenda a peer's app sent, in a shape this file and the tab can use whatever it put in it: items are objects
// with text and finite numbers (one that isn't is kept in its place, marked `bad`, so `current` still points at
// the right one), `current` is -1 or one of them. null when it isn't an agenda at all
const MAX_ITEMS = 60
const MAX_ITEM_MINUTES = 24 * 60
const MAX_SPENT = 1e9
const finite = (value, fallback) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback
const words = (value, max) =>
  typeof value === 'string' ? (value.length > max ? value.slice(0, max) : value) : ''

export function cleanAgenda(raw) {
  if (!raw || typeof raw !== 'object') return null
  const sent = Array.isArray(raw.items) ? raw.items.slice(0, MAX_ITEMS) : []
  const items = sent.map((item) => {
    if (!item || typeof item !== 'object') {
      return {
        id: '',
        title: '',
        minutes: 0,
        owner: null,
        notes: '',
        done: false,
        spent: 0,
        bad: true
      }
    }
    return {
      id: typeof item.id === 'number' ? String(item.id) : words(item.id, 100),
      title: words(item.title, 300),
      minutes: Math.min(MAX_ITEM_MINUTES, Math.max(0, finite(item.minutes, 0))),
      owner: typeof item.owner === 'string' && item.owner ? item.owner.slice(0, 200) : null,
      notes: words(item.notes, 2000),
      done: item.done === true,
      spent: Math.min(MAX_SPENT, Math.max(0, finite(item.spent, 0)))
    }
  })
  const current = Number.isInteger(raw.current) ? raw.current : -1
  return {
    items,
    current: current >= 0 && current < items.length ? current : -1,
    since: finite(raw.since, 0),
    by: typeof raw.by === 'string' ? raw.by : null,
    at: finite(raw.at, 0)
  }
}

// An agenda's `current` item and how long it ran: { item, elapsed, planned, left, over }, or
// null when none is on. `planned` is 0 for an item with no minutes (it never runs over)
export function timerOf(agenda, now) {
  if (!agenda || agenda.current < 0 || !agenda.items[agenda.current]) return null
  const item = agenda.items[agenda.current]
  const elapsed = item.spent + Math.max(0, now - agenda.since)
  const planned = item.minutes * 60000
  return {
    item,
    elapsed,
    planned,
    left: planned > 0 ? Math.max(0, planned - elapsed) : 0,
    over: planned > 0 && elapsed > planned,
    overBy: planned > 0 ? Math.max(0, elapsed - planned) : 0
  }
}

// How an item reads in the list: 'spent' (it ran, with a plan or not), 'left' (not started, with
// a plan), or 'none'. `current` counts the stint going on now
export function itemTime(agenda, index, now) {
  const item = agenda.items[index]
  const running = index === agenda.current ? Math.max(0, now - agenda.since) : 0
  const spent = item.spent + running
  const planned = item.minutes * 60000
  if (index === agenda.current && planned > 0) {
    return spent > planned
      ? { kind: 'over', ms: spent - planned }
      : { kind: 'left', ms: planned - spent }
  }
  if (spent > 0) {
    return { kind: planned > 0 && spent > planned ? 'over-done' : 'spent', ms: spent, planned }
  }
  return planned > 0 ? { kind: 'plan', ms: planned } : { kind: 'none', ms: 0 }
}

// Whether the agenda was started at some point: something was checked off or ran
export function started(agenda) {
  return !!agenda && agenda.items.some((item) => item.done || item.spent > 0)
}

// The agenda is over: it was started and no item is on
export function ended(agenda) {
  return !!agenda && agenda.current < 0 && started(agenda)
}

// The items nobody got to: not checked off, in the agenda's order
export function undiscussed(agenda) {
  // a row that came broken is nobody's to put on the next meeting
  return agenda ? agenda.items.filter((item) => !item.done && !item.bad) : []
}

// The vote that counts now: for the item on and the stint of it that began at `since`
export function voteFor(agenda) {
  if (!agenda || agenda.current < 0 || !agenda.items[agenda.current]) return null
  return { item: agenda.items[agenda.current].id, since: agenda.since }
}

// The votes to move on, out of the people in the call (call events' people, who carry `moveOn`):
// { voters: [key], total, needed, reached }. More than half of the people in the call have to
// vote; a vote for another item, or another stint of this one, counts for nothing
export function tallyOf(agenda, people) {
  const vote = voteFor(agenda)
  const total = people.length
  const needed = Math.floor(total / 2) + 1
  if (!vote) return { voters: [], total, needed, reached: false }
  const voters = people
    .filter((person) => person?.moveOn?.item === vote.item && person.moveOn.since === vote.since)
    .map((person) => person.key)
  return { voters, total, needed, reached: total > 0 && voters.length >= needed }
}

// Whether `me` already voted (a vote for the item on now)
export function votedBy(agenda, people, me) {
  return tallyOf(agenda, people).voters.includes(me)
}

export function nextUndone(agenda, from) {
  for (let i = from + 1; i < agenda.items.length; i++) if (!agenda.items[i].done) return i
  for (let i = 0; i < from; i++) if (!agenda.items[i].done) return i
  return -1
}

const copy = ({ id, title, minutes, owner, notes, done, spent }) => ({
  id,
  title,
  minutes,
  owner,
  notes,
  done,
  spent
})

// The state after moving to another item (or -1: none), the time on the one left kept
export function moved(agenda, index, now) {
  const items = agenda.items.map(copy)
  if (agenda.current >= 0) items[agenda.current].spent += Math.max(0, now - agenda.since)
  return { items, current: index, since: index === -1 ? 0 : now }
}

// The state after an item is done: checked off, and the next one that isn't done goes on
export function completed(agenda, index, now) {
  const items = agenda.items.map(copy)
  if (agenda.current >= 0) items[agenda.current].spent += Math.max(0, now - agenda.since)
  items[index].done = true
  const next = nextUndone({ ...agenda, items }, index)
  return { items, current: next, since: next === -1 ? 0 : now }
}

// The state after the people in the call voted to move on from the item on: it is checked off
// (the group closed it) and the next one that isn't done goes on. Anyone may still open it again
export function movedOn(agenda, now) {
  return completed(agenda, agenda.current, now)
}

// The state after the agenda is ended with items left: nothing is on, nothing is checked off
export function ending(agenda, now) {
  return moved(agenda, -1, now)
}

// The state with an item added at the end (up to 30)
export function added(agenda, item) {
  const items = agenda ? agenda.items.map(copy) : []
  if (items.length >= 30) return null
  items.push(item)
  return {
    items,
    current: agenda ? agenda.current : -1,
    since: agenda ? agenda.since : 0
  }
}

// The agenda as the room keeps it (workers/lib/rules.js): a row that came broken from a peer is left out rather
// than sent for the room to refuse, an owner that isn't an identity key is nobody, and the item on stays the same
// item (or the next one not done, or none)
const ITEM_ID = /^[A-Za-z0-9_-]{1,40}$/
const IDENTITY = /^[0-9a-f]{64}$/
export function sendable(agenda) {
  const ids = new Set()
  const kept = []
  let current = -1
  agenda.items.forEach((item, i) => {
    const title = typeof item?.title === 'string' ? item.title.slice(0, 120) : ''
    if (!item || item.bad || !title.trim() || !ITEM_ID.test(item.id) || ids.has(item.id)) return
    ids.add(item.id)
    if (i === agenda.current) current = kept.length
    kept.push({
      id: item.id,
      title,
      minutes: Math.min(240, Math.max(0, Math.round(finite(item.minutes, 0)))),
      owner: typeof item.owner === 'string' && IDENTITY.test(item.owner) ? item.owner : null,
      notes: typeof item.notes === 'string' ? item.notes.slice(0, 500) : '',
      done: item.done === true,
      spent: Math.min(6 * 3600000, Math.max(0, Math.round(finite(item.spent, 0))))
    })
  })
  if (agenda.current >= 0 && current === -1) {
    current = kept.findIndex((item) => !item.done)
  }
  const since = current === -1 ? 0 : Math.max(0, Math.round(finite(agenda.since, 0)))
  return { ...agenda, items: kept.slice(0, 30), current: current < 30 ? current : -1, since }
}

// ms as m:ss, or h:mm:ss from an hour
export function clockText(ms) {
  const total = Math.max(0, Math.round(finite(ms, 0) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const two = (n) => String(n).padStart(2, '0')
  return h > 0 ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s)
}
