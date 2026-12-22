import * as bus from './bus.js'
import * as events from './events.js'
import * as settings from './settings.js'
import * as ai from './ai.js'
import * as found from './found.js'
import { getMe, onMe } from './me.js'
import { request } from './request.js'
import {
  written,
  current as currentFor,
  expandedOf,
  pointCount
} from './views/call/my-notes-model.js'
import { secureOf } from './views/chat/secure.js'
import { withSlides } from './views/notes/slides-model.js'
import {
  wasHeard,
  forget as forgetHeard,
  forgetRoom as forgetRoomVoices,
  forgetAll as forgetVoices
} from './room-voices.js'
import {
  stepsOf,
  foundKinds,
  worthPreparing,
  remember,
  missedOf,
  rowsAgain,
  stepsLeft,
  paused,
  ROW_STEP
} from './views/call/after-plan.js'

const SETTLE = 3000
const KEY = 'capy:after:'

const states = new Map()
const listeners = new Set()
const queue = []
const calls = new Map()
const expanding = new Map()
let running = null
let inCall = false
let hooks = { nameOf: (roomId, key) => key.slice(0, 6), tasksOf: () => [], onChapters: noop }

export function mount(given) {
  hooks = { ...hooks, ...given }
  events.on('call-state', (state) => {
    inCall = !!state
    if (inCall && running) stopRunning()
    else if (!inCall) later(next)
  })
  bus.on('calls', ({ roomId, calls: list }) => {
    calls.set(roomId, list || [])
    catchUp(roomId)
  })
  for (const type of ['room-erased', 'room-left']) {
    bus.on(type, ({ roomId }) => forgetRoom(roomId))
  }
  events.on('erase-here', ({ key }) => {
    if (key) forgetIdentity(key)
    forgetVoices()
  })
  onMe((me) => {
    if (me !== false) return
    queue.length = 0
    if (running) stopRunning(false)
    states.clear()
    calls.clear()
    changed(null)
  })
}

export function inACall() {
  return inCall
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function changed(callId) {
  for (const fn of listeners) fn(callId)
}

export function stateOf(callId) {
  return states.get(callId) || null
}

function setState(callId, fields) {
  states.set(callId, {
    step: null,
    error: '',
    noModel: false,
    rows: null,
    ...states.get(callId),
    ...fields
  })
  changed(callId)
}

function setRow(callId, row, fields) {
  const state = states.get(callId)
  if (!state?.rows) return
  setState(callId, { rows: { ...state.rows, [row]: fields } })
}

function wantsNow() {
  return {
    minutes: settings.get('autoMinutes') !== false,
    findings: found.enabled('findings'),
    questions: found.enabled('questions')
  }
}

function kept() {
  const me = getMe()
  if (!me) return null
  try {
    const value = JSON.parse(localStorage.getItem(KEY + me.key) || 'null')
    return { joined: value?.joined || [], done: value?.done || [] }
  } catch {
    return { joined: [], done: [] }
  }
}

function keep(next) {
  const me = getMe()
  if (!me) return
  try {
    localStorage.setItem(KEY + me.key, JSON.stringify(next))
  } catch {}
}

export function joined(roomId, callId) {
  if (!callId || secureOf(roomId)) return
  const saved = kept()
  if (!saved || saved.joined.some((entry) => entry.callId === callId)) return
  const ids = remember(
    saved.joined.map((entry) => entry.callId),
    callId
  )
  const entries = [...saved.joined, { roomId, callId }]
  keep({ ...saved, joined: entries.filter((entry) => ids.includes(entry.callId)) })
}

function markDone(callId) {
  const saved = kept()
  if (saved) keep({ ...saved, done: remember(saved.done, callId) })
}

export function forgetIdentity(key) {
  try {
    localStorage.removeItem(KEY + key)
  } catch {}
}

export function ended(roomId, callId) {
  if (!callId || secureOf(roomId)) return
  joined(roomId, callId)
  const busy = running?.callId === callId || queue.some((entry) => entry.callId === callId)
  const state = states.get(callId)
  if (!busy && state) states.set(callId, { ...state, rows: null })
  enqueue(roomId, callId)
}

export function retry(roomId, callId, step = null) {
  if (secureOf(roomId)) return
  enqueue(roomId, callId, true, step ? [step] : null)
}

function enqueue(roomId, callId, first = false, only = null) {
  if (running?.callId === callId || queue.some((entry) => entry.callId === callId)) return
  const entry = { roomId, callId, only }
  if (first) queue.unshift(entry)
  else queue.push(entry)
  const was = states.get(callId)?.rows
  setState(callId, {
    roomId,
    step: 'waiting',
    error: '',
    noModel: false,
    rows: rowsAgain(was, wantsNow(), only)
  })
  later(next)
}

function catchUp(roomId) {
  const saved = kept()
  if (!saved || secureOf(roomId)) return
  const mine = saved.joined.filter((entry) => entry.roomId === roomId)
  for (const entry of missedOf(mine, saved.done, calls, Date.now())) {
    // a call waiting for names or a Try again doesn't run the voices once more by itself
    const state = states.get(entry.callId)
    if (!state?.voices && !state?.voicesError) enqueue(entry.roomId, entry.callId)
  }
}

function forgetRoom(roomId) {
  const me = getMe()
  for (const callId of forgetRoomVoices(roomId)) if (me) ai.dropRoom(me.key + '/' + roomId, callId)
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].roomId === roomId) queue.splice(i, 1)
  if (running?.roomId === roomId) stopRunning(false)
  for (const [callId, state] of states) if (state.roomId === roomId) states.delete(callId)
}

let timer = null
function later(fn) {
  clearTimeout(timer)
  timer = setTimeout(fn, SETTLE)
}

function stopRunning(again = true) {
  const current = running
  current.cancelled = true
  current.cancel?.()
  if (again) {
    queue.unshift({ roomId: current.roomId, callId: current.callId, only: current.only })
    giveWay(current.callId)
  }
}

function giveWay(callId) {
  const rows = states.get(callId)?.rows
  setState(callId, { step: 'waiting', ...(rows && { rows: paused(rows) }) })
}

async function next() {
  if (running || inCall || queue.length === 0 || !getMe()) return
  const entry = queue.shift()
  const current = { ...entry, cancel: null, cancelled: false }
  running = current
  try {
    await prepare(current)
    if (!current.cancelled && !current.waiting) markDone(entry.callId)
  } catch (err) {
    if (current.cancelled) {
      // stopped here (a call began, a log out): stopRunning said what comes next
    } else if (err.cancelled) {
      queue.unshift(entry)
      giveWay(entry.callId)
    } else setState(entry.callId, { step: null, error: err.message })
  } finally {
    running = null
    if (!current.cancelled || !inCall) later(next)
  }
}

function readNotes(roomId, callId) {
  const answer = bus.once(
    'notes',
    (message) => message.roomId === roomId && message.callId === callId
  )
  bus.send('get-notes', { roomId, callId })
  return answer
}

function agendaOf(notes) {
  const items = notes.agenda?.items || notes.meeting?.agenda || []
  return items.map(({ title, minutes, spent = 0, done = false }) => ({
    title,
    minutes,
    spent,
    done
  }))
}

async function prepare(current) {
  const { roomId, callId } = current
  const me = getMe()
  if (!me || secureOf(roomId)) return
  if (wasHeard(callId) && !(await voicesStep(current, me.key + '/' + roomId))) return
  if (!(await ai.ready('llm'))) {
    setState(callId, { step: null, noModel: true, rows: null })
    return
  }
  const notes = await readNotes(roomId, callId)
  if (current.cancelled) return
  if (!worthPreparing(notes.segments)) {
    setState(callId, { step: null, rows: null })
    return
  }
  const space = me.key + '/' + roomId
  const nameOf = (key) => hooks.nameOf(roomId, key)
  const spoken = notes.segments.filter((segment) => segment.text)
  const people = [
    ...new Map([
      ...notes.people.map((p) => [p.key, nameOf(p.key)]),
      ...spoken.map((s) => [s.name ? s.key + ':' + s.voice : s.key, s.name || nameOf(s.key)])
    ]).values()
  ]
  const transcript = spoken.map((segment) => ({
    name: segment.name || nameOf(segment.key),
    startMs: segment.startMs,
    endMs: segment.endMs,
    text: segment.text
  }))
  const shown = withSlides(transcript, notes.slides, nameOf)
  const wants = wantsNow()
  const mine = await readMine(roomId, callId).catch((error) => ({ error }))
  if (current.cancelled) return
  const mineToo = !current.only || current.only.includes('mynotes')
  wants.mynotes =
    mineToo &&
    (!!mine.error || (written(mine.lines).length > 0 && !currentFor(mine.lines, mine.expanded)))
  const rows = rowsAgain(states.get(callId)?.rows, wants, mineToo ? ['mynotes'] : [])
  setState(callId, { rows })
  const steps = stepsLeft(rows, stepsOf(wants)).filter(
    (step) => !current.only || current.only.includes(step)
  )
  const errors = []
  try {
    for (const step of steps) {
      if (current.cancelled) return
      setState(callId, { step, error: '' })
      try {
        if (step === 'minutes') {
          await minutesStep(current, notes, { transcript: shown, people, space })
        } else if (step === 'found') await foundStep(current, notes, wants)
        else if (step === 'chapters') await chaptersStep(current, { transcript, space })
        else await myNotesStep(current, mine, { transcript, people })
      } catch (err) {
        if (err.cancelled || current.cancelled) throw err
        errors.push(err.message)
        failStep(callId, step, err.message)
      }
    }
    if (!current.cancelled) setState(callId, { step: null, error: errors[0] || '' })
  } finally {
    ai.unload('llm').catch(noop)
  }
}

// false keeps the call unfinished until names, Skip or Try again: waiting, failed, or cancelled
async function voicesStep(current, space) {
  const { callId } = current
  if (states.get(callId)?.voices) {
    current.waiting = true
    setState(callId, { step: null, rows: null })
    return false
  }
  setState(callId, {
    step: 'voices',
    error: '',
    voices: null,
    voicesError: '',
    percentage: undefined
  })
  const offProgress = ai.onProgress(({ kind, percentage }) => {
    if (kind === 'room' && percentage !== undefined && !current.cancelled) {
      setState(callId, { step: 'voices', percentage })
    }
  })
  const job = ai.roomVoices(space, callId)
  current.cancel = job.cancel
  try {
    let segments
    try {
      ;({ segments } = await job.promise)
    } catch (err) {
      if (err.cancelled || current.cancelled) throw err
      current.waiting = true
      setState(callId, { step: null, voicesError: err.message, rows: null })
      return false
    }
    if (current.cancelled) return false
    if (Array.isArray(segments) && segments.length > 0) {
      current.waiting = true
      setState(callId, { step: null, voices: segments, rows: null })
      return false
    }
    forgetHeard(callId)
    ai.dropRoom(space, callId)
    return true
  } finally {
    current.cancel = null
    offProgress()
  }
}

// every line is signed and appended, so a long call takes longer than a plain request
const SAVE_WAIT = 2 * 60 * 1000

export async function nameVoices(roomId, callId, names) {
  const state = states.get(callId)
  const me = getMe()
  if (!state?.voices || !me) throw new Error('Something went wrong. Try again.')
  const segments = state.voices.map(({ voice, startMs, endMs, text }) => ({
    callId,
    startMs,
    endMs,
    text,
    lang: '',
    voice,
    ...(names[voice] && { name: names[voice] })
  }))
  await request(
    'add-voices',
    { roomId, callId, segments },
    'voices-added',
    (message) => message.callId === callId,
    SAVE_WAIT
  )
  doneWithVoices(roomId, callId, me)
}

export function skipVoices(roomId, callId) {
  const me = getMe()
  if (me) doneWithVoices(roomId, callId, me)
}

function doneWithVoices(roomId, callId, me) {
  ai.dropRoom(me.key + '/' + roomId, callId)
  forgetHeard(callId)
  setState(callId, { voices: null, voicesError: '' })
  retry(roomId, callId)
}

function failStep(callId, step, error) {
  const rows = states.get(callId)?.rows
  if (!rows) return
  const next = { ...rows }
  for (const [row, of] of Object.entries(ROW_STEP)) {
    if (of !== step || !next[row]) continue
    if (next[row].state === 'running') next[row] = { state: 'failed', error }
    else if (next[row].state === 'waiting') next[row] = { state: 'skipped' }
  }
  if (!Object.entries(ROW_STEP).some(([row, of]) => of === step && next[row]?.state === 'failed')) {
    const first = Object.keys(ROW_STEP).find(
      (row) => ROW_STEP[row] === step && next[row]?.state === 'skipped'
    )
    if (first) next[first] = { state: 'failed', error }
  }
  setState(callId, { rows: next })
}

async function minutesStep(current, notes, { transcript, people, space }) {
  const { roomId, callId } = current
  const job = {}
  current.cancel = () => job.cancel?.()
  setRow(callId, 'minutes', { state: 'running' })
  const { minutes, model } = await ai.writeMinutes(transcript, people, {
    agenda: agendaOf(notes),
    space,
    callId,
    job,
    onProgress: (percentage, counts) => {
      if (!current.cancelled) setRow(callId, 'minutes', { state: 'running', ...counts })
    }
  })
  current.cancel = null
  if (current.cancelled) return
  setRow(callId, 'minutes', { state: 'done' })
  events.emit('my-minutes', { roomId, callId })
  const now = await readNotes(roomId, callId)
  if (!now.minutes) {
    bus.send('set-minutes', { roomId, callId, minutes, model })
    events.emit('minutes-written', { roomId, callId })
  }
}

async function foundStep(current, notes, wants) {
  const { roomId, callId } = current
  const kinds = foundKinds(wants)
  const entries = found.entriesOf(notes.segments, (key) => hooks.nameOf(roomId, key))
  current.cancel = () => found.cancelScan(callId)
  const outcome = await found.scan(roomId, callId, {
    entries,
    people: found.peopleOf(
      entries,
      notes.people.map((person) => hooks.nameOf(roomId, person.key))
    ),
    marks: notes.marks || [],
    tasks: hooks.tasksOf(roomId).filter((task) => task.callId === callId),
    kinds,
    onKind: ({ kind, phase, counts }) => {
      if (current.cancelled) return
      if (phase !== 'done') return setRow(callId, kind, { state: 'running', ...counts })
      const count = found.countOf(callId)
      setRow(
        callId,
        kind,
        kind === 'findings'
          ? { state: 'done', decisions: count.decisions, tasks: count.tasks }
          : { state: 'done', count: count.questions }
      )
    }
  })
  current.cancel = null
  if (outcome === 'cancelled') {
    const err = new Error('Cancelled')
    err.cancelled = true
    throw err
  }
  if (outcome === false) {
    throw new Error(found.stateOf(callId).error || 'Something went wrong. Try again.')
  }
}

async function chaptersStep(current, { transcript, space }) {
  const { callId } = current
  setRow(callId, 'chapters', { state: 'running' })
  const job = ai.chapters(space, callId, transcript, {
    onProgress: (percentage, counts) => {
      if (!current.cancelled) setRow(callId, 'chapters', { state: 'running', ...counts })
    }
  })
  current.cancel = () => job.cancel()
  const answer = await job.promise
  current.cancel = null
  if (current.cancelled) return
  const list = Array.isArray(answer?.chapters) ? answer.chapters : []
  setRow(callId, 'chapters', { state: 'done', count: list.length })
  hooks.onChapters(callId)
}

function readMine(roomId, callId) {
  return request(
    'get-my-notes',
    { roomId, callId },
    'my-notes',
    (message) => message.callId === callId
  )
}

async function myNotesStep(current, mine, { transcript, people }) {
  const { roomId, callId } = current
  if (mine.error) throw mine.error
  setRow(callId, 'mynotes', { state: 'running' })
  const job = expandMine(roomId, callId, mine.lines, transcript, people, (percentage, counts) => {
    if (!current.cancelled) setRow(callId, 'mynotes', { state: 'running', ...counts })
  })
  current.cancel = () => job.cancel()
  const expanded = await job.promise
  current.cancel = null
  if (current.cancelled) return
  setRow(callId, 'mynotes', { state: 'done', count: pointCount(expanded) })
}

// one per call, shared with the notes view, so an older answer never lands over a newer one
export function expandMine(roomId, callId, lines, transcript, people, onProgress) {
  if (!expanding.has(callId)) {
    const job = ai.expandMyNotes(lines, transcript, people, { onProgress })
    const promise = (async () => {
      const answer = await job.promise
      const expanded = expandedOf(answer?.expanded, lines, answer?.model)
      const now = await readMine(roomId, callId)
      if (!currentFor(now.lines, expanded)) {
        events.emit('my-notes', { roomId, callId })
        throw new Error('Your notes changed after the AI read them.')
      }
      await request(
        'set-my-notes-expanded',
        { roomId, callId, expanded },
        'my-notes',
        (message) => message.callId === callId
      )
      events.emit('my-notes', { roomId, callId })
      return expanded
    })().finally(() => expanding.delete(callId))
    expanding.set(callId, { promise, cancel: job.cancel })
  }
  return expanding.get(callId)
}

export function preparingIn(roomId, kind) {
  const out = []
  for (const [callId, state] of states) {
    if (state.roomId !== roomId || !state.rows) continue
    const row = state.rows[kind]
    if (row && (row.state === 'running' || row.state === 'waiting')) out.push({ callId, row })
  }
  return out.sort((a, b) => (a.row.state === 'running' ? -1 : b.row.state === 'running' ? 1 : 0))
}

function noop() {}
