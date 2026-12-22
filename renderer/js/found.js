import * as bus from './bus.js'
import * as ai from './ai.js'
import * as settings from './settings.js'
import { t } from './i18n.js'
import { toast } from './ui/toast.js'
import { secureOf } from './views/chat/secure.js'

const TIMING = { findingsEvery: 90000, followEvery: 60000, minLines: 4, followLines: 3 }
const CONTEXT_LINES = 4
const FOLLOW_LINES = 12
const UNLOAD_AFTER = 15000
const KEPT = 40

const SETTINGS = {
  findings: 'suggestFindings',
  agenda: 'suggestAgenda',
  questions: 'suggestQuestions'
}
const ADDS = { 'add-found-decision': 'decision', 'add-found-task': 'task', 'keep-question': 'kept' }

const states = new Map()
const scanning = new Map()
const listeners = new Set()

function timing() {
  try {
    return { ...TIMING, ...JSON.parse(localStorage.getItem('capy:found-timing') || '{}') }
  } catch {
    return TIMING
  }
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function changed(callId) {
  for (const fn of listeners) fn(callId)
}

export function enabled(kind) {
  return settings.get(SETTINGS[kind]) !== false
}

export function unavailable(live = false) {
  if (ai.noModel('llm')) return 'model'
  const model = ai.picked('llm')
  if (!live || !model) return null
  ai.keepFitsFresh()
  return ai.inCallWeight(model) ? 'big' : null
}

export function stateOf(callId) {
  let state = states.get(callId)
  if (!state) {
    state = restore(callId)
    states.set(callId, state)
  }
  return state
}

function fresh() {
  return {
    roomId: '',
    decisions: [],
    tasks: [],
    questions: null,
    scanned: false,
    lines: 0,
    at: 0,
    running: { findings: false, follow: false },
    scan: null,
    error: '',
    ranLive: false,
    follow: { candidate: null, count: 0, hint: null, dismissed: [], lines: 0, at: 0 }
  }
}

export function entriesOf(segments, nameOf) {
  return (segments || [])
    .filter((segment) => segment.text)
    .sort((a, b) => a.startMs - b.startMs)
    .map((segment) => ({
      key: segment.key,
      name: segment.name || nameOf(segment.key),
      startMs: segment.startMs,
      text: segment.text
    }))
}

export function peopleOf(entries, extra = []) {
  return [...new Set([...extra, ...entries.map((entry) => entry.name)].filter(Boolean))]
}

function norm(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function hash(text) {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

function callDay(callId) {
  const ms = Number(String(callId).slice(0, 15))
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const date = new Date(ms)
  const pad = (number) => String(number).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
}

function stamp(kind, item, words) {
  return { ...item, id: kind + ':' + item.momentMs + ':' + hash(norm(words)), kind }
}

function knownOf(state, { marks = [], tasks = [] }) {
  return {
    decisions: [
      ...marks.filter((mark) => mark.kind === 'decision' && mark.text).map((mark) => mark.text),
      ...state.decisions.map((item) => item.text)
    ],
    tasks: [
      ...tasks.map((task) => task.title),
      ...marks.filter((mark) => mark.kind === 'task').map((mark) => mark.text),
      ...state.tasks.map((item) => item.title)
    ]
  }
}

export function live(
  roomId,
  callId,
  { entries, people = [], marks = [], tasks = [], agenda = null }
) {
  if (!callId || secureOf(roomId)) return
  const state = stateOf(callId)
  state.roomId = roomId
  const spacing = timing()
  const now = Date.now()
  if (
    enabled('findings') &&
    !state.running.findings &&
    entries.length - state.lines >= spacing.minLines &&
    now - state.at >= spacing.findingsEvery
  ) {
    findLive(roomId, callId, { entries, people, marks, tasks })
  }
  const follow = state.follow
  if (
    enabled('agenda') &&
    agendaOpen(agenda) &&
    !state.running.follow &&
    entries.length - follow.lines >= spacing.followLines &&
    now - follow.at >= spacing.followEvery
  ) {
    followLive(roomId, callId, { entries, agenda })
  }
}

export function lookNow(roomId, callId, context) {
  if (!callId || secureOf(roomId)) return
  const state = stateOf(callId)
  state.roomId = roomId
  if (!state.running.findings && context.entries.length > 0) findLive(roomId, callId, context, true)
  if (agendaOpen(context.agenda) && !state.running.follow) {
    followLive(roomId, callId, { ...context, now: true })
  }
}

function agendaOpen(agenda) {
  return !!agenda && agenda.items.length > 0 && agenda.items.some((item) => !item.done)
}

async function findLive(roomId, callId, { entries, people, marks, tasks }, asked = false) {
  const state = stateOf(callId)
  if (!asked && (unavailable(true) || ai.strained())) return
  if (asked && unavailable()) {
    state.error = unavailable() === 'model' ? t('No model on this computer') : ''
    changed(callId)
    return
  }
  state.running.findings = true
  state.ranLive = true
  const from = Math.max(0, state.lines - CONTEXT_LINES)
  state.lines = entries.length
  state.at = Date.now()
  changed(callId)
  try {
    const { result } = await ai.detect('findings', {
      entries: entries.slice(from),
      people,
      known: knownOf(state, { marks, tasks }),
      day: callDay(callId)
    }).promise
    take(state, result)
    state.error = ''
  } catch (err) {
    if (!err.cancelled) state.error = t(err.message)
  } finally {
    state.running.findings = false
    persist(callId)
    changed(callId)
  }
}

function take(state, result) {
  for (const item of result.decisions || []) {
    const next = stamp('decision', item, item.text)
    if (!state.decisions.some((other) => other.id === next.id)) state.decisions.push(next)
  }
  for (const item of result.tasks || []) {
    const next = stamp('task', item, item.title)
    if (!state.tasks.some((other) => other.id === next.id)) state.tasks.push(next)
  }
}

async function followLive(roomId, callId, { entries, agenda, now = false }) {
  const state = stateOf(callId)
  if (!now && (unavailable(true) || ai.strained())) return
  if (now && unavailable()) return
  const follow = state.follow
  state.running.follow = true
  state.ranLive = true
  follow.lines = entries.length
  follow.at = Date.now()
  try {
    const { result } = await ai.detect('follow', {
      entries: entries.slice(-FOLLOW_LINES),
      agenda: agenda.items.map((item) => ({ title: item.title }))
    }).promise
    heard(follow, result.match, now)
  } catch {
  } finally {
    state.running.follow = false
    changed(callId)
  }
}

function heard(follow, match, now) {
  if (!match) {
    follow.candidate = null
    follow.count = 0
    follow.hint = null
    return
  }
  follow.count = follow.candidate === match.index ? follow.count + 1 : 1
  follow.candidate = match.index
  follow.hint = follow.count >= 2 || now ? match : null
}

export function followHint(callId, agenda) {
  const follow = states.get(callId)?.follow
  const hint = follow?.hint
  if (!hint || !agenda) return null
  const item = agenda.items[hint.index]
  if (!item || item.done || hint.index === agenda.current) return null
  if (follow.dismissed.includes(hint.index)) return null
  return hint
}

export function dismissFollow(callId, index) {
  const follow = stateOf(callId).follow
  if (!follow.dismissed.includes(index)) follow.dismissed.push(index)
  changed(callId)
}

export function followMoved(callId) {
  const follow = stateOf(callId).follow
  follow.hint = null
  follow.candidate = null
  follow.count = 0
  follow.dismissed = []
  changed(callId)
}

export function stop(callId) {
  const state = states.get(callId)
  if (!state?.ranLive) return
  setTimeout(() => ai.unload('llm').catch(() => {}), UNLOAD_AFTER)
}

export async function scan(
  roomId,
  callId,
  { entries, people = [], marks = [], tasks = [], kinds, onKind = null }
) {
  if (secureOf(roomId)) return
  const state = stateOf(callId)
  if (state.scan) return false
  state.roomId = roomId
  state.error = ''
  state.scan = { percentage: 0 }
  changed(callId)
  const wanted = kinds || ['findings', 'questions']
  const steps = wanted.length
  let outcome = null
  try {
    if (entries.length === 0) throw new Error('Nothing in this call was transcribed')
    for (const [i, kind] of wanted.entries()) {
      tell(onKind, { kind, phase: 'start', counts: null })
      const onProgress = (percentage, counts = null) => {
        state.scan = { percentage: Math.round((i * 100 + percentage) / steps) }
        changed(callId)
        tell(onKind, { kind, phase: 'progress', counts })
      }
      const known = knownOf(state, { marks, tasks })
      const job = ai.detect(kind, { entries, people, known, day: callDay(callId) }, { onProgress })
      scanning.set(callId, job)
      const { result } = await job.promise
      if (kind === 'findings') take(state, result)
      else {
        const before = new Map((state.questions || []).map((item) => [item.id, item]))
        state.questions = result.questions.map((item) => {
          const next = stamp('question', item, item.question)
          return before.has(next.id) ? { ...next, status: before.get(next.id).status } : next
        })
      }
      tell(onKind, { kind, phase: 'done', counts: null })
    }
    state.scanned = true
  } catch (err) {
    if (err.cancelled) outcome = 'cancelled'
    else state.error = t(err.message)
  } finally {
    scanning.delete(callId)
    state.scan = null
    persist(callId)
    changed(callId)
  }
  return outcome === 'cancelled' ? outcome : !state.error
}

function tell(fn, event) {
  try {
    fn?.(event)
  } catch (err) {
    console.error('found:', err?.message)
  }
}

export function countOf(callId) {
  const state = states.get(callId)
  const kept = (list) => (list || []).filter((item) => item.status !== 'dismissed').length
  return {
    decisions: kept(state?.decisions),
    tasks: kept(state?.tasks),
    questions: kept(state?.questions)
  }
}

export function cancelScan(callId) {
  scanning.get(callId)?.cancel()
}

function ask(callId, item, pending, type, fields) {
  item.pending = pending
  persist(callId)
  changed(callId)
  bus.send(type, fields)
}

export function addDecision(roomId, callId, item) {
  ask(callId, item, 'decision', 'add-found-decision', {
    roomId,
    callId,
    text: item.text,
    momentMs: item.momentMs
  })
}

export function addTask(roomId, callId, item) {
  ask(callId, item, 'task', 'add-found-task', {
    roomId,
    callId,
    title: item.title,
    owner: item.owner,
    due: item.due,
    day: item.day,
    momentMs: Math.max(1, item.momentMs)
  })
}

export function questionToTask(roomId, callId, item) {
  ask(callId, item, 'task', 'add-found-task', {
    roomId,
    callId,
    title: item.question,
    momentMs: Math.max(1, item.momentMs)
  })
}

export function keep(roomId, callId, item) {
  ask(callId, item, 'kept', 'keep-question', { roomId, callId, text: item.question })
}

export function dismiss(callId, item) {
  item.status = 'dismissed'
  persist(callId)
  changed(callId)
}

const SETTLED = { decision: 'added', task: 'made', kept: 'kept' }

function everyItem(state) {
  return [...state.decisions, ...state.tasks, ...(state.questions || [])]
}

bus.on('found-added', ({ kind, roomId, existed }) => {
  for (const [callId, state] of states) {
    if (state.roomId !== roomId) continue
    for (const item of everyItem(state)) {
      if (item.pending !== kind) continue
      item.status = existed === true && item.kind !== 'question' ? 'present' : SETTLED[kind]
      delete item.pending
    }
    persist(callId)
    changed(callId)
  }
})

bus.on('error', ({ request, roomId, message }) => {
  if (!(request in ADDS)) return
  for (const [callId, state] of states) {
    if (state.roomId !== roomId) continue
    for (const item of everyItem(state)) if (item.pending === ADDS[request]) delete item.pending
    persist(callId)
    changed(callId)
  }
  toast(t(message || 'Couldn’t add that. Try again.'))
})

export function suggestions(callId, { marks = [], tasks = [] } = {}) {
  const state = states.get(callId)
  if (!state) return { decisions: [], tasks: [] }
  const decided = new Set(
    marks.filter((mark) => mark.kind === 'decision').map((mark) => norm(mark.text))
  )
  const owned = new Set([
    ...tasks.map((task) => norm(task.title)),
    ...marks.filter((mark) => mark.kind === 'task').map((mark) => norm(mark.text))
  ])
  const seen = (list, set, done) =>
    list
      .filter((item) => item.status !== 'dismissed')
      .map((item) =>
        item.status || !set.has(norm(done(item))) ? item : { ...item, status: 'present' }
      )
  return {
    decisions: seen(state.decisions, decided, (item) => item.text),
    tasks: seen(state.tasks, owned, (item) => item.title)
  }
}

export function openQuestions(callId, { tasks = [] } = {}) {
  const list = states.get(callId)?.questions
  if (!list) return null
  const taskOf = (item) => tasks.find((task) => norm(task.title) === norm(item.question))
  return list
    .filter((item) => item.status !== 'dismissed')
    .map((item) => {
      const task = item.status ? null : taskOf(item)
      if (!task) return item
      return { ...item, status: task.callId === callId ? 'made' : task.meetingId ? 'kept' : 'made' }
    })
}

export function waiting(callId, context) {
  const { decisions, tasks } = suggestions(callId, context)
  return [...decisions, ...tasks].filter((item) => !item.status).length
}

export function waitingIn(roomId, known = () => ({})) {
  if (!roomId || secureOf(roomId)) return []
  const ids = new Set(states.keys())
  try {
    for (const id of JSON.parse(localStorage.getItem(KEY + 'index') || '[]')) ids.add(id)
  } catch {}
  const out = []
  for (const callId of ids) {
    if (typeof callId !== 'string' || stateOf(callId).roomId !== roomId) continue
    const { decisions, tasks } = suggestions(callId, known(callId) || {})
    const open = (list) => list.filter((item) => !item.status && !item.pending).length
    const entry = { callId, decisions: open(decisions), tasks: open(tasks) }
    if (entry.decisions > 0 || entry.tasks > 0) out.push(entry)
  }
  return out.sort((a, b) => (a.callId < b.callId ? 1 : -1))
}

const KEY = 'capy:found:'

function persist(callId) {
  const state = states.get(callId)
  if (!state || secureOf(state.roomId)) return
  try {
    const clean = (list) => list.map(({ pending, ...item }) => item)
    localStorage.setItem(
      KEY + callId,
      JSON.stringify({
        roomId: state.roomId,
        decisions: clean(state.decisions),
        tasks: clean(state.tasks),
        questions: state.questions && clean(state.questions),
        scanned: state.scanned,
        lines: state.lines,
        at: state.at,
        dismissed: state.follow.dismissed
      })
    )
    const index = JSON.parse(localStorage.getItem(KEY + 'index') || '[]').filter(
      (id) => id !== callId
    )
    index.push(callId)
    while (index.length > KEPT) localStorage.removeItem(KEY + index.shift())
    localStorage.setItem(KEY + 'index', JSON.stringify(index))
  } catch {}
}

function restore(callId) {
  const state = fresh()
  try {
    const saved = JSON.parse(localStorage.getItem(KEY + callId) || 'null')
    if (saved) {
      state.roomId = saved.roomId || ''
      state.decisions = saved.decisions || []
      state.tasks = saved.tasks || []
      state.questions = saved.questions || null
      state.scanned = !!saved.scanned
      state.lines = saved.lines || 0
      state.at = saved.at || 0
      state.follow.dismissed = saved.dismissed || []
    }
  } catch {}
  return state
}

export function forgetRoom(roomId) {
  for (const [callId, state] of states) if (state.roomId === roomId) states.delete(callId)
}
