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

export function started(agenda) {
  return !!agenda && agenda.items.some((item) => item.done || item.spent > 0)
}

export function ended(agenda) {
  return !!agenda && agenda.current < 0 && started(agenda)
}

export function undiscussed(agenda) {
  return agenda ? agenda.items.filter((item) => !item.done && !item.bad) : []
}

export function voteFor(agenda) {
  if (!agenda || agenda.current < 0 || !agenda.items[agenda.current]) return null
  return { item: agenda.items[agenda.current].id, since: agenda.since }
}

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

export function moved(agenda, index, now) {
  const items = agenda.items.map(copy)
  if (agenda.current >= 0) items[agenda.current].spent += Math.max(0, now - agenda.since)
  return { items, current: index, since: index === -1 ? 0 : now }
}

export function completed(agenda, index, now) {
  const items = agenda.items.map(copy)
  if (agenda.current >= 0) items[agenda.current].spent += Math.max(0, now - agenda.since)
  items[index].done = true
  const next = nextUndone({ ...agenda, items }, index)
  return { items, current: next, since: next === -1 ? 0 : now }
}

export function movedOn(agenda, now) {
  return completed(agenda, agenda.current, now)
}

export function ending(agenda, now) {
  return moved(agenda, -1, now)
}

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

export function clockText(ms) {
  const total = Math.max(0, Math.round(finite(ms, 0) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const two = (n) => String(n).padStart(2, '0')
  return h > 0 ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s)
}
