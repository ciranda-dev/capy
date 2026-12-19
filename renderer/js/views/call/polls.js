// The call's Polls tab: a quick poll, a planning poker round or a fist of five. Anyone in
// the call starts one and nobody hosts it. The worker keeps the live state in the call's presence
// (workers/lib/poll.js) and sends it here as `poll` messages; what a closed poll leaves is a
// signed record under the call, sent as `polls`, which this tab lists under the live card and the
// call's notes show afterwards (pollResultCard). The live card is poll-live.js, starting one
// poll-composer.js and a result's card poll-result.js.
//
//   poll    counts live, with who voted what unless the poll hides it
//   poker   a deck of cards; the votes are hidden until everyone voted or anyone reveals, and
//           then shown together with their spread
import * as bus from '../../bus.js'
import { toast } from '../../ui/toast.js'
import { t } from '../../i18n.js'
import { attempt, each, listOf, numberOf, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import {
  KINDS,
  MAX_PEOPLE,
  consensusLine,
  drawResult,
  el,
  isObject,
  nameOf,
  personOf,
  refChip,
  spreadText
} from './poll-result.js'
import { liveCard } from './poll-live.js'
import { composer } from './poll-composer.js'

const CONSENSUS = ['strong', 'agree', 'concerns', 'not-yet']
const MAX_CHOICES = 64 // cards in a deck: no real poll has more
const MAX_KEPT = 200 // results listed under the live poll
const MAX_MS = 359999000 // a call's clock stops at 99:59:59

const lives = new Map() // room id -> the live poll as the worker sent it, or none
const results = new Map() // call id -> the call's kept results
const tasks = new Map() // room id -> the room's tasks, to estimate one
const boards = new Map() // call id -> the elements of the call's board, to estimate a card
const views = new Map() // room id -> the tab's view: { element, update, ctx }
const listeners = new Set()

// What a peer's app sent is data of any shape: the live poll and the results are cleaned where
// they come in (cleanPoll, cleanResult), so what is drawn from them is always the right shape
bus.on(
  'poll',
  safely(({ roomId, poll }) => {
    const clean = cleanPoll(poll)
    if (clean) lives.set(roomId, clean)
    else lives.delete(roomId)
    // a view that can't draw it says so in its place, and the listeners still hear of it
    attempt(() => views.get(roomId)?.update())
    for (const fn of listeners) attempt(() => fn({ roomId, poll: clean }))
  })
)
bus.on(
  'polls',
  safely(({ callId, polls }) => {
    results.set(callId, listOf(polls).slice(-MAX_KEPT))
    for (const view of views.values()) {
      if (view.ctx.callId === callId) attempt(() => view.update())
    }
  })
)
bus.on(
  'tasks',
  safely((message) => {
    if (message.open) return // someone's question for open ones only
    tasks.set(message.roomId, listOf(message.tasks).filter(isObject))
    attempt(() => views.get(message.roomId)?.update())
  })
)
bus.on(
  'canvas',
  safely((message) => {
    boards.set(message.boardId, listOf(message.elements).filter(isObject))
    for (const view of views.values()) {
      if (view.ctx.callId === message.boardId) attempt(() => view.update())
    }
  })
)
bus.on(
  'error',
  safely(({ request, message }) => {
    if (['poll-start', 'poll-vote', 'poll-end'].includes(request)) {
      toast(t(textOf(message, 300)) || t('Couldn’t do that. Try again.'))
    }
  })
)

// The live poll as the worker sent it, in a shape that can be drawn whatever a peer's app put in
// it: a kind this app doesn't know is a plain poll, counts and votes line up with the options,
// numbers are finite and text is text. null when it isn't a poll at all
function cleanPoll(raw) {
  if (!isObject(raw)) return null
  const options = cleanOptions(raw.options)
  const kind = KINDS.includes(raw.kind) ? raw.kind : 'poll'
  const counts = listOf(raw.counts)
  const votes = Array.isArray(raw.votes) ? cleanVotes(raw.votes, options.length) : null
  return {
    id: textOf(raw.id, 200),
    kind,
    question: textOf(raw.question, 500),
    options,
    anon: raw.anon === true,
    // A hidden poll's votes are sealed until it closes, so there are no counts yet
    sealed: raw.sealed === true,
    counted: Array.isArray(raw.counts),
    ref: typeof raw.ref === 'string' ? raw.ref.slice(0, 200) : '',
    by: textOf(raw.by, 200),
    done: raw.done === true,
    mine: indexOf(raw.mine, options.length),
    total: Math.max(0, numberOf(raw.total, 0)),
    voters: Math.max(0, numberOf(raw.voters, 0)),
    voted: listOf(raw.voted)
      .filter((key) => typeof key === 'string')
      .slice(0, MAX_PEOPLE),
    counts: options.map((_, i) => Math.max(0, numberOf(counts[i], 0))),
    votes: votes ? votes.map(({ key, v }) => [key, v]) : null,
    spread: cleanSpread(raw.spread),
    consensus: CONSENSUS.includes(raw.consensus) ? raw.consensus : null
  }
}

// A kept result of a closed poll, cleaned the same way; null when it isn't one
function cleanResult(raw) {
  if (!isObject(raw)) return null
  const options = cleanOptions(raw.options)
  const tally = listOf(raw.tally)
  return {
    id: textOf(raw.id, 200),
    kind: KINDS.includes(raw.kind) ? raw.kind : 'poll',
    question: textOf(raw.question, 500),
    options,
    anon: raw.anon === true,
    ref: typeof raw.ref === 'string' ? raw.ref.slice(0, 200) : '',
    starter: textOf(raw.starter, 200),
    momentMs: Math.min(MAX_MS, Math.max(0, numberOf(raw.momentMs, 0))),
    tally: options.map((_, i) => Math.max(0, numberOf(tally[i], 0))),
    votes: cleanVotes(listOf(raw.votes), options.length),
    spread: cleanSpread(raw.spread),
    consensus: CONSENSUS.includes(raw.consensus) ? raw.consensus : null
  }
}

function cleanOptions(options) {
  return listOf(options)
    .slice(0, MAX_CHOICES)
    .map((option) => textOf(option, 200))
}

// An index into `size` options, or null
function indexOf(value, size) {
  return Number.isInteger(value) && value >= 0 && value < size ? value : null
}

// Votes as [key, index] pairs (the live poll) or { key, v } objects (a result), the ones with a
// person and one of the options kept
function cleanVotes(votes, size) {
  return votes
    .slice(0, MAX_PEOPLE)
    .map((vote) => (Array.isArray(vote) ? { key: vote[0], v: vote[1] } : vote))
    .filter(
      (vote) => isObject(vote) && typeof vote.key === 'string' && indexOf(vote.v, size) !== null
    )
    .map((vote) => ({ key: vote.key, v: vote.v }))
}

// The numbers of a closed round of poker or fist of five. min is null when no card was a number
function cleanSpread(raw) {
  if (!isObject(raw)) return null
  const strings = (list) => listOf(list).filter((key) => typeof key === 'string')
  const min = numberOf(raw.min, null)
  const max = numberOf(raw.max, null)
  const spread = { agree: raw.agree === true, high: strings(raw.high), low: strings(raw.low) }
  if (min === null || max === null) return { ...spread, min: null, max: null }
  return { ...spread, min, max, median: numberOf(raw.median, 0), mean: numberOf(raw.mean, 0) }
}

// fn({ roomId, poll }) whenever the live poll changes (null: it is gone)
export function onPoll(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// The call is over: its tab goes
export function dropPolls(roomId) {
  const view = views.get(roomId)
  views.delete(roomId)
  lives.delete(roomId)
  view?.ctx.callId && results.delete(view.ctx.callId)
}

// Draws the tab into `content`. ctx: { roomId, callId, who(key) → { key, name, tag, look, photo,
// me }, people() → the identity keys in the call }
export function renderPolls(content, ctx) {
  try {
    drawPolls(content, ctx)
  } catch (err) {
    // the tab never goes blank: it says so, and the next time it opens it is built again
    report(err)
    content.replaceChildren(brokenItem('div', 'polls'))
  }
}

function drawPolls(content, ctx) {
  let view = views.get(ctx.roomId)
  if (!view) {
    view = build(ctx.roomId)
    views.set(ctx.roomId, view)
  }
  Object.assign(view.ctx, ctx)
  if (ctx.callId && !boards.has(ctx.callId)) {
    boards.set(ctx.callId, [])
    bus.send('get-canvas', { roomId: ctx.roomId, boardId: ctx.callId })
  }
  if (ctx.callId && !results.has(ctx.callId)) {
    bus.send('get-polls', { roomId: ctx.roomId, callId: ctx.callId })
  }
  attempt(() => view.update())
  content.replaceChildren(view.element)
}

// ---- The tab

function build(roomId) {
  const ctx = { roomId, callId: null, who: null, people: () => [] }
  const element = el('div', 'polls')

  const head = el('header', 'call-ins__head')
  head.append(
    el('h2', 'call-ins__title', t('Polls')),
    el('span', 'call-ins__sub', t('Ask the call, estimate together or read consensus'))
  )

  const live = liveCard(roomId, ctx, (ref) => liveRef(ref, roomId, ctx))
  const compose = composer(roomId, () => ({
    tasks: tasks.get(roomId) || [],
    cards: boardCards(ctx.callId)
  }))
  const earlier = el('section', 'polls__earlier')
  earlier.setAttribute('aria-label', t('Earlier in this call'))
  const earlierTitle = el('h3', 'polls__title mono', t('EARLIER IN THIS CALL'))
  const earlierList = el('div', 'polls__list')
  earlier.append(earlierTitle, earlierList)
  element.append(head, live.element, compose.element, earlier)

  function update() {
    const poll = lives.get(roomId) || null
    attempt(() => live.update(poll))
    attempt(() => compose.update(poll))
    attempt(() => drawEarlier(poll))
  }

  function drawEarlier(poll) {
    const kept = listOf(results.get(ctx.callId)).filter(
      (item) => !poll || !isObject(item) || item.id !== poll.id
    )
    earlier.hidden = kept.length === 0
    const shown = [...kept].reverse()
    earlierList.replaceChildren(
      ...each(
        shown,
        (item) => pollResultCard(item, ctx.who),
        () => brokenItem('div', 'poll-result')
      )
    )
  }

  return { element, update, ctx }
}

// What a poll is about: a task of the room or a card of the call's board
function liveRef(ref, roomId, ctx) {
  const [type, id] = ref.split(':')
  let title = ''
  if (type === 'task') {
    title = textOf((tasks.get(roomId) || []).find((task) => task.id === id)?.title, 300)
  } else title = boardCards(ctx.callId).find((card) => card.id === id)?.text || ''
  return refChip(type, title)
}

// The cards of the call's board that can be estimated: shapes and notes with words on them
function boardCards(callId) {
  const kinds = ['sticky', 'rect', 'ellipse', 'diamond', 'component']
  return (boards.get(callId) || [])
    .filter((item) => !item.deleted && kinds.includes(item.data?.type) && item.data.text)
    .map((item) => ({ id: item.id, text: textOf(item.data.text, 500).replace(/\s+/g, ' ').trim() }))
    .filter((card) => card.text)
}

// ---- What a closed poll left

// A kept poll as a call's notes save it (renderer/js/export.js): the question, its kind
// in words, each option with its count (a planning poker round's or a fist of five's only the
// cards somebody chose), who chose it only where the Polls tab shows who (a hidden poll keeps its
// counts alone), and the spread and its reading as the card says them. Null when it isn't one
export function pollExport(raw, who) {
  const poll = cleanResult(raw)
  if (!poll) return null
  const named = poll.kind !== 'poll' || !poll.anon
  const rows = poll.options
    .map((label, i) => {
      const chose = poll.votes.filter((vote) => vote.v === i)
      return {
        label,
        count: Math.max(poll.tally[i], named ? chose.length : 0),
        who: named ? chose.map((vote) => nameOf(personOf(who, vote.key))) : null
      }
    })
    .filter((row) => poll.kind === 'poll' || row.count > 0)
  const read =
    poll.kind === 'fist'
      ? consensusLine(poll.consensus) || ''
      : poll.kind === 'poker' && poll.spread?.agree
        ? t('Everyone who voted chose the same card.')
        : ''
  return {
    question: poll.question,
    kind:
      poll.kind === 'poker'
        ? t('planning poker')
        : poll.kind === 'fist'
          ? t('fist of five')
          : t('quick poll'),
    rows,
    spread: poll.kind === 'poll' ? '' : spreadText(poll.spread),
    read
  }
}

// A kept result as a card, for the tab's list and the call's notes; who(key) → { key, name, tag,
// look, photo }
export function pollResultCard(raw, who) {
  try {
    const poll = cleanResult(raw)
    if (poll) return drawResult(poll, who, resultRef)
  } catch (err) {
    report(err)
  }
  return brokenItem('article', 'poll-result')
}

function resultRef(ref) {
  const [type, id] = ref.split(':')
  return refChip(type, type === 'task' ? textOf(lookupTask(id)?.title, 300) : '')
}

function lookupTask(id) {
  for (const list of tasks.values()) {
    const found = list.find((task) => task.id === id)
    if (found) return found
  }
  return null
}
