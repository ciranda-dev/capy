// What this device prepares by itself once a call is over for it: your own minutes, the decisions, tasks and
// unanswered questions to add with a click, and the chapters of the transcript, so they are waiting the first time
// the notes open. Each device that was in the call does it for itself, with the model on this computer (QVAC);
// with none nothing runs and the notes say so.
//
// One call at a time and one helper after the other; never while you are in another call, in a secure room, or for
// a call where nothing was transcribed; a log out or leaving the room stops it. What it makes stays on this
// device, per identity, and Log out and erase removes it. Nothing reaches the room without a click, except the
// minutes when the room has none of the call yet (as the last one out's always were, so an older app and someone
// with no model still have some). A call never prepared (Capy quit or crashed) is prepared at the next start.
import * as bus from './bus.js'
import * as events from './events.js'
import * as settings from './settings.js'
import * as ai from './ai.js'
import * as found from './found.js'
import { getMe, onMe } from './me.js'
import { secureOf } from './views/chat/secure.js'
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

const SETTLE = 3000 // ms after a call: the last segments land first
const KEY = 'capy:after:' // + identity key: { joined: [{ roomId, callId }], done: [callId] }

const states = new Map() // call id -> { roomId, step, error, noModel, rows }
const listeners = new Set()
const queue = [] // [{ roomId, callId }], the next first
const calls = new Map() // room id -> the room's call list, as the worker pushes it
let running = null // { roomId, callId, cancel, cancelled }
let inCall = false
let hooks = { nameOf: (roomId, key) => key.slice(0, 6), tasksOf: () => [], onChapters: noop }

// nameOf(roomId, key) → the name people see; tasksOf(roomId) → the room's tasks as the window
// has them; onChapters(callId) → the chapters of a call were written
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
  // Log out and erase: what this device kept of the identity goes
  events.on('erase-here', ({ key }) => {
    if (key) forgetIdentity(key)
  })
  onMe((me) => {
    if (me !== false) return
    // logged out: nothing goes on for an identity that isn't here any more
    queue.length = 0
    if (running) stopRunning(false)
    states.clear()
    calls.clear()
    changed(null)
  })
}

// Whether what waits here waits for a call to end (you are in one), or only for its turn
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

// What is being prepared for a call, or null: { step: 'waiting' | 'minutes' | 'found' | 'chapters' | null, error,
// noModel, rows }. rows is what each helper is doing (after-plan.js ROWS): { minutes, findings, questions,
// chapters }, each { state, done?, total?, count?, decisions?, tasks?, error? }; done and total only when the
// worker counted them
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

// One row's outcome so far, the others as they were
function setRow(callId, row, fields) {
  const state = states.get(callId)
  if (!state?.rows) return
  setState(callId, { rows: { ...state.rows, [row]: fields } })
}

// What the switches in Settings → Notes & AI ask for now
function wantsNow() {
  return {
    minutes: settings.get('autoMinutes') !== false,
    findings: found.enabled('findings'),
    questions: found.enabled('questions')
  }
}

// Kept per identity: the calls this device was in, and those it prepared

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

// You are in a room's call: remembered, so its notes are prepared even if Capy stops before it ends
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

// Log out and erase: what this device kept of the identity goes
export function forgetIdentity(key) {
  try {
    localStorage.removeItem(KEY + key)
  } catch {}
}

// A call is over for you: its notes are prepared once it's your turn (a moment, for the last
// segments to land)
export function ended(roomId, callId) {
  if (!callId || secureOf(roomId)) return
  joined(roomId, callId)
  // the call may have grown since it was prepared (you came back to it): everything again, unless
  // it is on its way already
  const busy = running?.callId === callId || queue.some((entry) => entry.callId === callId)
  const state = states.get(callId)
  if (!busy && state) states.set(callId, { ...state, rows: null })
  enqueue(roomId, callId)
}

// Again, for a call whose preparing failed or was never done ("Try again" in its notes). step:
// the one helper to run again ('minutes', 'found' or 'chapters'); without one, what isn't done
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

// At a start: the calls of a room this device was in, and never prepared
function catchUp(roomId) {
  const saved = kept()
  if (!saved || secureOf(roomId)) return
  const mine = saved.joined.filter((entry) => entry.roomId === roomId)
  for (const entry of missedOf(mine, saved.done, calls, Date.now())) {
    enqueue(entry.roomId, entry.callId)
  }
}

function forgetRoom(roomId) {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].roomId === roomId) queue.splice(i, 1)
  if (running?.roomId === roomId) stopRunning(false)
  for (const [callId, state] of states) if (state.roomId === roomId) states.delete(callId)
}

let timer = null
function later(fn) {
  clearTimeout(timer)
  timer = setTimeout(fn, SETTLE)
}

// Stops what runs; again: it goes back to the head of the queue, for after the call, and what
// was running waits again (what is done stays done)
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
    if (!current.cancelled) markDone(entry.callId)
  } catch (err) {
    if (current.cancelled) {
      // stopped here (a call began, a log out): stopRunning said what comes next
    } else if (err.cancelled) {
      // something you asked for went first (Ask, the minutes on a click): this goes on after it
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

// The helpers of one call, one after the other
async function prepare(current) {
  const { roomId, callId } = current
  const me = getMe()
  if (!me || secureOf(roomId)) return
  // With no model on this computer nothing runs, and nothing downloads by itself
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
  const people = [...new Set([...notes.people.map((p) => p.key), ...spoken.map((s) => s.key)])].map(
    nameOf
  )
  const transcript = spoken.map((segment) => ({
    name: nameOf(segment.key),
    startMs: segment.startMs,
    endMs: segment.endMs,
    text: segment.text
  }))
  const wants = wantsNow()
  // the rows follow the switches as they are now: one turned off is off, one turned on waits
  const rows = rowsAgain(states.get(callId)?.rows, wants, [])
  setState(callId, { rows })
  // what is still to do: a step done earlier in this run of the app isn't done twice
  const steps = stepsLeft(rows, stepsOf(wants)).filter(
    (step) => !current.only || current.only.includes(step)
  )
  // A helper that fails doesn't stop the next one: its error is what the notes say, with a retry
  const errors = []
  try {
    for (const step of steps) {
      if (current.cancelled) return
      setState(callId, { step, error: '' })
      try {
        if (step === 'minutes') await minutesStep(current, notes, { transcript, people, space })
        else if (step === 'found') await foundStep(current, notes, wants)
        else await chaptersStep(current, { transcript, space })
      } catch (err) {
        if (err.cancelled || current.cancelled) throw err
        errors.push(err.message)
        failStep(callId, step, err.message)
      }
    }
    if (!current.cancelled) setState(callId, { step: null, error: errors[0] || '' })
  } finally {
    ai.unload('llm').catch(noop) // a few GB of memory, back to the system
  }
}

// A step that failed: the row that ran says why, the ones of the same step that never ran say so
function failStep(callId, step, error) {
  const rows = states.get(callId)?.rows
  if (!rows) return
  const next = { ...rows }
  for (const [row, of] of Object.entries(ROW_STEP)) {
    if (of !== step || !next[row]) continue
    if (next[row].state === 'running') next[row] = { state: 'failed', error }
    else if (next[row].state === 'waiting') next[row] = { state: 'skipped' }
  }
  // a step that failed before any of its rows started: the first one says why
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
    // the parts of a long call done, as the worker counts them
    onProgress: (percentage, counts) => {
      if (!current.cancelled) setRow(callId, 'minutes', { state: 'running', ...counts })
    }
  })
  current.cancel = null
  if (current.cancelled) return
  setRow(callId, 'minutes', { state: 'done' })
  events.emit('my-minutes', { roomId, callId })
  // The room's minutes, if it has none yet: an older app and someone with no model read them.
  // They are the AI's words: nothing in them becomes a task or a decision by itself; the
  // next step finds those, each with the line it comes from, for a person to add
  const now = await readNotes(roomId, callId)
  if (!now.minutes) {
    bus.send('set-minutes', { roomId, callId, minutes, model })
    events.emit('minutes-written', { roomId, callId }) // the room's index, for Ask, catches up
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
    // each look, as it starts, moves and ends: its row, and what it found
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

// What is prepared now in a room's calls, for the panels where the results land (the Tasks and Decisions
// panels): [{ callId, row }] of the rows of `kind` ('findings', 'chapters'…) that wait or run, the call running
// first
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
