export const LANE_HEAD = 56
export const LANE_FOOT = 44
export const LANE_PAD = 16
export const CARD_GAP = 10
export const FRAME_HEAD = 64
export const DOTS = 5
export const RETRO = 'retro'
export const BOARD = 'board'
export const KEY_PART = 12

export const META = new Set([
  'problem',
  'timer',
  'retro',
  'ready',
  'vote',
  'board',
  'comment',
  'react'
])
export const REACTIONS = ['👍', '❤️', '🎉', '😂', '🤔', '👀']
export const STAMPS = ['yes', 'no', 'star', 'question', 'important', 'plus']
export const CONTAINERS = new Set(['frame', 'lane'])

export const LABELS = ['bug', 'feature', 'design', 'research', 'urgent', 'chore']
export const LABEL_COLORS = {
  bug: 'red',
  feature: 'lilac',
  design: 'rose',
  research: 'sky',
  urgent: 'honey',
  chore: 'gray'
}
export const POINTS = [1, 2, 3, 5, 8, 13]

function box(data) {
  const x = Math.min(data.x, data.x + data.w)
  const y = Math.min(data.y, data.y + data.h)
  return { x, y, w: Math.abs(data.w), h: Math.abs(data.h) }
}

function centerOf(data) {
  const b = box(data)
  return [b.x + b.w / 2, b.y + b.h / 2]
}

function within([px, py], b) {
  return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h
}

export function containerAt(point, list, types = CONTAINERS, skip = null) {
  let found = null
  for (const item of list) {
    if (item.id === skip || !types.has(item.data.type)) continue
    if (!within(point, box(item.data))) continue
    if (!found || (item.data.z ?? 0) >= (found.data.z ?? 0)) found = item
  }
  return found
}

export function insideOf(container, list) {
  const b = box(container.data)
  return list.filter(
    (item) =>
      item.id !== container.id &&
      !CONTAINERS.has(item.data.type) &&
      !META.has(item.data.type) &&
      Number.isFinite(item.data.x) &&
      within(centerOf(item.data), b)
  )
}

const LANES = new Set(['lane'])

export function laneOf(card, list) {
  return containerAt(centerOf(card), list, LANES)
}

export function cardsIn(lane, list) {
  return insideOf(lane, list)
    .filter((item) => item.data.type === 'card')
    .sort((a, b) => a.data.y - b.data.y || (a.id < b.id ? -1 : 1))
}

export function stack(lane, cards) {
  const b = box(lane.data)
  let y = b.y + LANE_HEAD
  const places = []
  for (const card of cards) {
    places.push({ id: card.id, x: b.x + LANE_PAD, y })
    y += card.data.h + CARD_GAP
  }
  const needed = y - b.y + LANE_FOOT
  return { places, h: Math.max(b.h, needed) }
}

export function laneState(lane, list) {
  const cards = cardsIn(lane, list)
  const limit = Number.isSafeInteger(lane.data.limit) && lane.data.limit > 0 ? lane.data.limit : 0
  let points = 0
  for (const card of cards) if (POINTS.includes(card.data.points)) points += card.data.points
  return { count: cards.length, limit, over: limit > 0 && cards.length > limit, points }
}

export function isDone(card, list) {
  return !!laneOf(card, list)?.data.done
}

export function doneLane(list, done) {
  const lanes = list
    .filter((item) => item.data.type === 'lane' && !!item.data.done === done)
    .sort((a, b) => a.data.x - b.data.x || a.data.y - b.data.y)
  return lanes[0] || null
}

export function tagOf(text) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

export function taskIdOf(boardId, elementId) {
  return boardId + '.' + tagOf('canvas:' + elementId)
}

export function taskTitle(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}

export function taskOfCard(card, done, endOfDay) {
  const task = { title: taskTitle(card.text) || '…', owner: card.owner || '', done }
  if (card.due) {
    task.due = card.due
    task.dueAt = endOfDay(card.due)
  } else {
    task.due = ''
    task.dueAt = 0
  }
  return task
}

export function syncTasks(list, tasks, me) {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const toTasks = []
  const toCards = []
  for (const item of list) {
    if (item.data.type !== 'card' || !item.data.task) continue
    const task = byId.get(item.data.task)
    if (!task) continue
    const done = isDone(item.data, list)
    if (task.done === done) continue
    if ((item.at ?? 0) > (task.at ?? 0)) {
      if (item.by === me) toTasks.push({ id: task.id, done })
    } else {
      toCards.push({ id: item.id, done: task.done })
    }
  }
  return { toTasks, toCards }
}

export function reactId(key, emoji, target) {
  return 'rx-' + String(key).slice(0, KEY_PART) + '-' + REACTIONS.indexOf(emoji) + '-' + target
}

export function reactionsOf(list, me) {
  const on = new Map()
  for (const item of list) {
    const { data } = item
    if (item.deleted || data.type !== 'react' || data.on !== true) continue
    if (!REACTIONS.includes(data.emoji) || item.id !== reactId(item.by, data.emoji, data.target)) {
      continue
    }
    if (!on.has(data.target)) on.set(data.target, new Map())
    const per = on.get(data.target)
    const entry = per.get(data.emoji) || { emoji: data.emoji, count: 0, mine: false }
    entry.count++
    if (item.by === me) entry.mine = true
    per.set(data.emoji, entry)
  }
  const out = new Map()
  for (const [target, per] of on) {
    out.set(
      target,
      REACTIONS.filter((emoji) => per.has(emoji)).map((emoji) => per.get(emoji))
    )
  }
  return out
}

export function commentsOf(list) {
  const on = new Map()
  for (const item of list) {
    const { data } = item
    if (item.deleted || data.type !== 'comment' || typeof data.text !== 'string') continue
    if (typeof data.on !== 'string' || !data.text.trim()) continue
    if (!on.has(data.on)) on.set(data.on, [])
    on.get(data.on).push({ id: item.id, text: data.text, by: item.by, at: data.made || item.at })
  }
  for (const comments of on.values()) {
    comments.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
  }
  return on
}

export function voteId(key, target) {
  return 'vt-' + String(key).slice(0, KEY_PART) + '-' + target
}

export function readyId(key) {
  return 'rd-' + String(key).slice(0, KEY_PART)
}

export function tally(list, me, dots = DOTS) {
  const per = new Map()
  for (const item of list) {
    if (item.deleted || item.data.type !== 'vote') continue
    if (item.id !== voteId(item.by, item.data.on)) continue
    const n = Number.isSafeInteger(item.data.n) ? Math.max(0, Math.min(dots, item.data.n)) : 0
    if (n === 0) continue
    if (!per.has(item.by)) per.set(item.by, [])
    per.get(item.by).push({ on: item.data.on, n })
  }
  const on = new Map()
  let used = 0
  for (const [key, votes] of per) {
    votes.sort((a, b) => (a.on < b.on ? -1 : 1))
    let left = dots
    for (const vote of votes) {
      const n = Math.min(left, vote.n)
      left -= n
      if (n === 0) continue
      const entry = on.get(vote.on) || { count: 0, mine: 0 }
      entry.count += n
      if (key === me) entry.mine += n
      on.set(vote.on, entry)
    }
    if (key === me) used = dots - left
  }
  return { on, used, left: dots - used }
}

export function readyOf(list) {
  const ready = new Map()
  for (const item of list) {
    if (item.deleted || item.data.type !== 'ready' || item.id !== readyId(item.by)) continue
    const count = Number.isSafeInteger(item.data.count) ? Math.max(0, item.data.count) : 0
    ready.set(item.by, { ready: item.data.ready === true, count })
  }
  return ready
}

export function allReady(people, ready) {
  return people.length > 0 && people.every((key) => ready.get(key)?.ready === true)
}

export function countdownLeft(countdown, now, since) {
  if (!countdown) return null
  const total = Number.isSafeInteger(countdown.ms) ? countdown.ms : 0
  const before = Number.isFinite(countdown.elapsedMs) ? countdown.elapsedMs : 0
  const elapsed = before + (countdown.running ? Math.max(0, now - since) : 0)
  return Math.max(0, total - elapsed)
}

export function revealPlaces(columns, stickies, { w = 190, h = 150, gap = 14 } = {}) {
  const places = []
  for (const column of columns) {
    const b = box(column.data)
    const inside = stickies
      .filter((item) => within(centerOf(item.data), b))
      .sort((a, c) => (a.by < c.by ? -1 : a.by > c.by ? 1 : a.id < c.id ? -1 : 1))
    const across = Math.max(1, Math.floor((b.w - gap) / (w + gap)))
    inside.forEach((item, i) => {
      places.push({
        id: item.id,
        x: Math.round(b.x + gap + (i % across) * (w + gap)),
        y: Math.round(b.y + FRAME_HEAD + Math.floor(i / across) * (h + gap))
      })
    })
  }
  return places
}

export function nextInColumn(column, list, { w = 190, h = 150, gap = 14 } = {}) {
  const b = box(column.data)
  const inside = insideOf(column, list)
  const across = Math.max(1, Math.floor((b.w - gap) / (w + gap)))
  const i = inside.length
  return {
    x: Math.round(b.x + gap + (i % across) * (w + gap)),
    y: Math.round(b.y + FRAME_HEAD + Math.floor(i / across) * (h + gap))
  }
}

export function markdown(list, { title = '', nameOf = (key) => key, t = (text) => text } = {}) {
  const lanes = list
    .filter((item) => item.data.type === 'lane')
    .sort((a, b) => a.data.x - b.data.x || a.data.y - b.data.y)
  const lines = []
  if (title) lines.push('# ' + title, '')
  const goal = list.find((item) => item.data.type === 'sticky' && item.data.goal)
  if (goal?.data.text) lines.push('**' + t('Sprint goal') + ':** ' + taskTitle(goal.data.text), '')
  for (const lane of lanes) {
    const state = laneState(lane, list)
    let head = '## ' + (taskTitle(lane.data.text) || t('Lane')) + ' (' + state.count
    if (state.limit) head += '/' + state.limit
    head += ')'
    if (state.points) head += ' · ' + t('{n} pts', { n: state.points })
    lines.push(head, '')
    const cards = cardsIn(lane, list)
    if (cards.length === 0) lines.push('_' + t('No cards') + '_')
    for (const card of cards) {
      const data = card.data
      let line = '- [' + (lane.data.done ? 'x' : ' ') + '] ' + (taskTitle(data.text) || '…')
      const extra = []
      if (POINTS.includes(data.points)) extra.push(t('{n} pts', { n: data.points }))
      if (data.owner) extra.push('@' + nameOf(data.owner))
      if (data.due) extra.push(t('due {date}', { date: data.due }))
      for (const label of Array.isArray(data.labels) ? data.labels : []) {
        extra.push('`' + label + '`')
      }
      if (extra.length) line += ' — ' + extra.join(', ')
      lines.push(line)
      for (const item of Array.isArray(data.checklist) ? data.checklist : []) {
        if (item) lines.push('  - [' + (item.done ? 'x' : ' ') + '] ' + taskTitle(item.text))
      }
    }
    lines.push('')
  }
  return lines.join('\n').trim() + '\n'
}
