// A call's notes in the main pane, opened by 'open-notes' { roomId, callId, tab?, at?, key?, mark? }
import * as bus from '../bus.js'
import * as events from '../events.js'
import * as router from '../router.js'
import * as settings from '../settings.js'
import * as ai from '../ai.js'
import * as found from '../found.js'
import { getMe } from '../me.js'
import { t, liveWords, onLanguage } from '../i18n.js'
import { request } from '../request.js'
import { attempt, report, listOf } from '../safe.js'
import { avatar } from '../ui/avatar.js'
import { icon } from '../ui/icons.js'
import { toast } from '../ui/toast.js'
import { createBoard } from './call/canvas/board.js'
import { createNotes } from './call/shared-notes.js'
import { pollResultCard } from './call/polls.js'
import { createChapters } from './call/chapters.js'
import * as afterCall from '../after-call.js'
import {
  members,
  rooms,
  tasks,
  who,
  nameOf,
  el,
  whenOf,
  shownMinutes,
  titleOf
} from './notes/state.js'
import { minutesView, agendaOf } from './notes/minutes.js'
import { waitingOf } from './notes/found.js'
import {
  minutesText,
  transcriptText,
  saveTranscript,
  hasDocument,
  saveMarkdown,
  savePdf,
  documentOf
} from './notes/document.js'
import { transcriptView } from './notes/transcript.js'
import { insightsView } from './notes/insights.js'
import { exportButton } from './notes/export-menu.js'

const TABS = liveWords(() => [
  ['minutes', t('Minutes')],
  ['transcript', t('Transcript')],
  ['insights', t('Insights')],
  ['notes', t('Notes')],
  ['canvas', t('Canvas')],
  ['polls', t('Polls')]
])

const writing = new Map() // call id -> { phase: 'reading' | 'download' | 'writing', percentage }

let root = null

let open = null // { roomId, callId, notes, tab, at, found }

const chapters = createChapters({
  nameOf: (roomId, key) => nameOf(roomId, key),
  space: (roomId) => (getMe() ? getMe().key + '/' + roomId : null),
  onChange: (callId) => {
    if (open?.callId === callId && open.tab === 'transcript') render()
  }
})

export function mount(element) {
  root = element
  root.classList.add('notes')
  // a new language redraws the notes where they were read
  onLanguage(() => {
    if (!open) return
    const scrolled = [...root.querySelectorAll('*')]
      .filter((node) => node.scrollTop > 0 && typeof node.className === 'string' && node.className)
      .map((node) => [node.className.split(' ')[0], node.scrollTop])
    render()
    for (const [name, top] of scrolled) {
      const node = root.querySelector('.' + window.CSS.escape(name))
      if (node) node.scrollTop = top
    }
  })
  bus.on('rooms', ({ rooms: list }) => {
    for (const room of listOf(list)) if (room && typeof room === 'object') rooms.set(room.id, room)
  })
  bus.on('members', (message) => {
    members.set(message.roomId, listOf(message.members))
    if (open && open.roomId === message.roomId) render()
  })
  bus.on('notes', (message) => {
    if (open?.roomId !== message.roomId || open.callId !== message.callId) return
    open.notes = message
    render()
  })
  bus.on('moments', (message) => {
    if (open?.roomId !== message.roomId || open.moments?.ask !== message.ask) return
    open.moments.value = message.moments
    render()
  })
  // Newer segments or minutes for the call on screen: read it again
  bus.on('calls', ({ roomId, calls }) => {
    if (!open || open.roomId !== roomId) return
    const call = listOf(calls).find((item) => item?.id === open.callId)
    const seen = open.notes
    if (!call || !seen) return
    if (call.segments !== seen.segments.length || !!call.minutes !== !!seen.minutes) {
      bus.send('get-notes', { roomId, callId: open.callId })
    }
  })
  // someone approved the minutes on screen: read who again
  bus.on('approvals', ({ roomId, approvals }) => {
    if (!open || open.roomId !== roomId || !open.notes?.minutes) return
    const now = approvals?.[open.callId]
    const shown = open.notes.minutes
    const same =
      JSON.stringify([...(now?.by || [])].sort()) ===
        JSON.stringify([...listOf(shown.approvedBy)].sort()) &&
      JSON.stringify([...(now?.earlier || [])].sort()) ===
        JSON.stringify([...listOf(shown.approvedEarlier)].sort())
    if (!same) bus.send('get-notes', { roomId, callId: open.callId })
  })
  bus.on('tasks', (message) => {
    if (message.open) return // someone's question for open ones only
    tasks.set(message.roomId, listOf(message.tasks))
    if (open && open.roomId === message.roomId && open.tab === 'minutes') render()
  })
  events.on('open-notes', ({ roomId, callId, tab, at, key, mark, section }) =>
    show(roomId, callId, tab, at, key, mark, section)
  )
  // What this computer prepares by itself after a call: the notes on screen follow it
  afterCall.mount({
    nameOf: (roomId, key) => nameOf(roomId, key),
    tasksOf: (roomId) => tasks.get(roomId) || [],
    onChapters: (callId) => chapters.reload(callId)
  })
  afterCall.onChange((callId) => {
    if (!open || (callId !== null && open.callId !== callId)) return
    if (open.tab === 'minutes' || open.tab === 'transcript') render()
  })
  events.on('my-minutes', ({ roomId, callId }) => {
    if (open?.roomId === roomId && open.callId === callId) readMine(roomId, callId)
  })
  found.onChange((callId) => {
    if (open?.callId === callId && open.tab === 'minutes') render()
  })
  bus.on('canvas', (message) => {
    if (!board || message.roomId !== board.roomId || message.boardId !== board.callId) return
    board.board.load(message.elements)
    board.loaded = true
    if (open?.callId === board.callId) render()
  })
  router.onPane((name) => {
    if (name !== 'notes') {
      open = null
      closeBoard()
      closeShared()
    }
  })
}

let board = null // { roomId, callId, board, loaded } while the Canvas tab has been opened

let shared = null // { roomId, callId, view } while the Notes tab has been opened

function closeShared() {
  shared?.view.destroy()
  shared = null
}

// Asked for as the notes open, so the tab shows only when someone wrote in it
function ensureShared(roomId, callId) {
  if (shared?.callId === callId) return
  closeShared()
  const next = { roomId, callId, loaded: false, view: null }
  next.view = createNotes({
    roomId,
    callId,
    me: getMe()?.key,
    who: (key) => who(roomId, key),
    people: () => members.get(roomId) || [],
    readOnly: true,
    onLoad: () => {
      next.loaded = true
      if (open?.callId === callId) render()
    }
  })
  shared = next
}

function sharedText() {
  return shared?.loaded ? shared.view.text().trim() : ''
}

function sharedView(roomId, callId) {
  ensureShared(roomId, callId)
  const view = el('div', 'notes-shared')
  const bar = el('div', 'notes-shared__bar')
  bar.append(el('h2', 'notes-shared__title', t('Shared notes')))
  shared.view.attach(view, bar)
  return view
}

function pollsView(roomId, notes) {
  const view = el('div', 'notes-polls')
  const polls = notes.polls || []
  if (polls.length === 0) {
    view.append(el('p', 'notes-polls__empty', t('Nobody started a poll in this call.')))
    return view
  }
  for (const poll of polls) {
    // One poll that can't be drawn is left out; the others still show
    const card = attempt(() => pollResultCard(poll, (key) => who(roomId, key)), null)
    if (card) view.append(card)
  }
  return view
}

function closeBoard() {
  if (!board) return
  board.board.destroy()
  board = null
}

// Asked for as the notes open, so the tab shows only when someone drew
function ensureBoard(roomId, callId) {
  if (board?.callId !== callId) {
    closeBoard()
    const me = getMe()
    board = {
      roomId,
      callId,
      loaded: false,
      board: createBoard({
        me: { key: me?.key, name: me?.name, look: me?.look ?? 0 },
        readOnly: true,
        who: (key) => who(roomId, key)
      })
    }
    bus.send('get-canvas', { roomId, boardId: callId })
  }
}

function canvasView(roomId, callId) {
  ensureBoard(roomId, callId)
  const view = el('div', 'notes-canvas-view')
  if (board.loaded && board.board.count() === 0) {
    view.append(el('p', 'notes-canvas__empty', t('Nobody drew on the canvas in this call.')))
  }
  const frame = el('div', 'notes-canvas')
  frame.append(board.board.element)
  view.append(frame)
  return view
}

// section 'found': the minutes open on what the AI found in the call
function show(roomId, callId, tab = 'minutes', at, key = null, mark = null, section = null) {
  const found = Number.isFinite(at) ? at : null
  // source: 'mine' or 'room', which minutes the tab shows when the two differ
  open = {
    roomId,
    callId,
    notes: null,
    tab,
    at: found,
    found,
    key,
    mark,
    mine: null,
    section,
    source: 'mine'
  }
  router.setPane('notes')
  render()
  bus.send('get-notes', { roomId, callId })
  readMine(roomId, callId)
  if (!tasks.has(roomId)) bus.send('get-tasks', { roomId })
  // The minutes need a model on this computer: ask the worker what is here
  if (tab === 'minutes') {
    ai.ready('llm').then(() => {
      if (open?.roomId === roomId && open.callId === callId) render()
    })
  }
}

function readMine(roomId, callId) {
  const me = getMe()
  if (!me) return
  ai.myMinutes(me.key + '/' + roomId, callId)
    .then((mine) => {
      if (open?.roomId !== roomId || open.callId !== callId) return
      open.mine = mine
      render()
    })
    .catch(() => {})
}

// Written here when you ask; after a call they are written by themselves (js/after-call.js)
async function writeMinutes(roomId, callId) {
  if (writing.has(callId)) return
  // with no model here, no download starts by itself
  if (!(await ai.ready('llm'))) {
    toast(t('Download a model in Settings → Notes & AI'))
    return
  }
  setWriting(callId, { phase: 'reading', percentage: 0 })
  const offProgress = ai.onProgress(({ kind, percentage }) => {
    if (kind === 'llm' && percentage !== undefined) {
      setWriting(callId, { phase: 'download', percentage })
    }
  })
  try {
    const notes = await readNotes(roomId, callId)
    const spoken = notes.segments.filter((segment) => segment.text)
    if (spoken.length === 0) {
      toast(t('Nothing in that call was transcribed, so there is nothing to write from.'))
      return
    }
    const people = [
      ...new Set([...notes.people.map((p) => p.key), ...spoken.map((s) => s.key)])
    ].map((key) => nameOf(roomId, key))
    const transcript = spoken.map((segment) => ({
      name: nameOf(roomId, segment.key),
      startMs: segment.startMs,
      text: segment.text
    }))
    setWriting(callId, { phase: 'writing', percentage: 0 })
    const me = getMe()
    const { minutes, model } = await ai.writeMinutes(transcript, people, {
      onProgress: (percentage) => setWriting(callId, { phase: 'writing', percentage }),
      agenda: agendaOf(notes),
      ...(me && { space: me.key + '/' + roomId, callId }) // kept as yours, on this device
    })
    // the room gets yours only when it has none yet: writing again never replaces anyone's
    if (!(await readNotes(roomId, callId)).minutes) {
      bus.send('set-minutes', { roomId, callId, minutes, model })
      events.emit('minutes-written', { roomId, callId }) // the room's index, for Ask, catches up
    }
    if (open?.roomId === roomId && open.callId === callId) readMine(roomId, callId)
    ai.unload('llm').catch(() => {}) // a few GB of memory, back to the system
  } catch (err) {
    toast(t("Couldn't write the minutes: {error}", { error: t(err.message) }))
  } finally {
    offProgress()
    writing.delete(callId)
    changed(callId)
  }
}

// A room that never answers ends the wait (30 s) instead of locking the Write button for ever
function readNotes(roomId, callId) {
  return request('get-notes', { roomId, callId }, 'notes', (message) => message.callId === callId)
}

function setWriting(callId, state) {
  writing.set(callId, state)
  changed(callId)
}

function changed(callId) {
  events.emit('minutes-progress', { callId, state: writing.get(callId) || null })
  if (open?.callId === callId) render()
}

// What the room's call card shows while minutes are being written here
export function writingState(callId) {
  return writing.get(callId) || null
}

function render() {
  if (!open) return
  // Whatever fails while drawing, the pane keeps a way back, and the next change draws again
  try {
    draw()
  } catch (err) {
    report(err)
    const back = el('button', 'btn notes__back')
    back.type = 'button'
    back.append(icon('chevronLeft'), document.createTextNode(t('Messages')))
    const roomId = open.roomId
    back.addEventListener('click', () => {
      router.setPane('chat')
      events.emit('open-room', { roomId })
    })
    root.replaceChildren(back, el('p', 'notes__empty', t("This part couldn't be shown.")))
  }
}

function draw() {
  const { roomId, callId, notes } = open
  const room = rooms.get(roomId)
  const minutes = shownMinutes(open, notes)

  const header = el('header', 'notes__header')
  const back = el('button', 'btn notes__back')
  back.type = 'button'
  back.append(icon('chevronLeft'), document.createTextNode(room?.name || t('Messages')))
  back.addEventListener('click', () => {
    router.setPane('chat')
    events.emit('open-room', { roomId })
  })
  const title = el('div', 'notes__title')
  const meeting = notes?.meeting || null
  title.append(
    el(
      'span',
      'notes__eyebrow mono',
      meeting ? t('MEETING NOTES · {title}', { title: meeting.title }) : t('CALL NOTES')
    ),
    el('h1', 'notes__name', titleOf(open, notes, roomId))
  )
  if (notes) title.append(attempt(() => el('p', 'notes__when', whenOf(notes)), ''))
  const actions = el('div', 'actions notes__actions')
  if (notes) {
    const faces = el('span', 'notes__faces')
    for (const person of notes.people.slice(0, 5)) {
      const profile = who(roomId, person.key)
      faces.append(
        avatar({
          key: profile.key,
          name: profile.name || profile.tag,
          look: profile.look ?? 0,
          size: 30
        })
      )
    }
    actions.append(faces)
  }
  // Export: nothing goes anywhere on its own; each save is written by main where the person picks
  if (notes) {
    const latest = () =>
      open && open.roomId === roomId && open.callId === callId && open.notes ? open.notes : notes
    const offers = []
    const spoken = notes.segments.some((segment) => segment.text)
    if (minutes) {
      offers.push({ label: t('Copy minutes'), copy: () => minutesText(open, notes, roomId) })
    }
    if (spoken) {
      offers.push({ label: t('Copy transcript'), copy: () => transcriptText(open, notes, roomId) })
    }
    if (sharedText()) offers.push({ label: t('Copy notes'), copy: () => sharedText() })
    if (spoken) {
      offers.push({ label: t('Save transcript…'), save: () => saveTranscript(open, notes, roomId) })
    }
    if (hasDocument(open, notes, roomId, callId, sharedText)) {
      const docOf = () => documentOf(latest(), roomId, callId, { open, shared, chapters })
      offers.push(
        // the notes as they are when the person picks: approvals can change while the tab is open
        { label: t('Save as Markdown…'), save: () => saveMarkdown(docOf) },
        { label: t('Save as PDF…'), save: (steps) => savePdf(docOf, steps) }
      )
    }
    if (offers.length) actions.append(exportButton(offers))
  }
  header.append(back, title, actions)

  const tabs = el('div', 'notes__tabs')
  tabs.setAttribute('role', 'tablist')
  // A tab empty for this call isn't there; they come once the room says what it holds
  if (notes) {
    ensureShared(roomId, callId)
    ensureBoard(roomId, callId)
    // the chapters, for Save as Markdown… and Save as PDF…
    if (notes.segments.some((segment) => segment.text)) chapters.ensure(roomId, callId, notes)
  }
  const has = {
    notes: !!sharedText(),
    canvas: !!board?.loaded && board.board.count() > 0,
    polls: (notes?.polls || []).length > 0
  }
  for (const [id, label] of TABS.filter(([id]) => has[id] !== false || id === open.tab)) {
    const tab = el('button', 'notes__tab' + (open.tab === id ? ' is-on' : ''))
    tab.append(el('span', 'notes__tab-label', label))
    const waits = id === 'minutes' && notes ? waitingOf(roomId, callId, notes) : 0
    if (waits > 0) {
      const badge = el('span', 'notes__tab-count mono', String(waits))
      badge.setAttribute('aria-label', t('Suggestions waiting: {number}', { number: waits }))
      tab.append(badge)
    }
    tab.type = 'button'
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-selected', String(open.tab === id))
    tab.addEventListener('click', () => {
      open.tab = id
      render()
      root.querySelector('.notes__tab.is-on')?.focus()
    })
    tabs.append(tab)
  }

  const body = el('div', 'notes__body')
  body.setAttribute('role', 'tabpanel')
  // A tab that can't be drawn shows a line; the header and the other tabs stay
  try {
    if (!notes) body.append(el('p', 'notes__empty', t('Reading the notes…')))
    else if (open.tab === 'minutes') {
      body.append(
        minutesView(roomId, callId, notes, {
          open,
          root,
          render,
          writing: writing.get(callId),
          onWrite: () => writeMinutes(roomId, callId)
        })
      )
    } else if (open.tab === 'transcript') {
      if (notes.segments.some((segment) => segment.text)) {
        chapters.ensure(roomId, callId, notes)
        const writing = afterCall.stateOf(callId)?.rows?.chapters || null
        body.append(chapters.card(roomId, callId, notes, { jump: jumpToChapter, writing }))
      }
      body.append(transcriptView(roomId, notes, open, chapters))
    } else if (open.tab === 'notes') body.append(sharedView(roomId, callId))
    else if (open.tab === 'canvas') body.append(canvasView(roomId, callId))
    else if (open.tab === 'polls') body.append(pollsView(roomId, notes))
    else body.append(insightsView(roomId, notes))
  } catch (err) {
    report(err)
    body.replaceChildren(el('p', 'notes__empty', t("This part couldn't be shown.")))
  }

  // Redrawn on every change of the call: the scroll and the focused control stay
  const kept = keptView(callId)
  root.replaceChildren(header, tabs, body)
  restoreView(kept, body)
  open.drawn = { callId, tab: open.tab }
  // Opened on what the AI found: the minutes scroll to it, once
  if (notes && open.section === 'found' && open.tab === 'minutes') {
    const box = root.querySelector('.found-notes')
    if (box) {
      box.scrollIntoView({ block: 'start' })
      open.section = null
    }
  }
  // Opened at a moment: the transcript scrolls to it, once
  if (notes && open.tab === 'transcript' && open.at !== null) {
    root.querySelector('.is-found')?.scrollIntoView({ block: 'center' })
    open.at = null
  }
}

// The focused control is found again by its classes and its place among the same ones
function keptView(callId) {
  const body = root.querySelector('.notes__body')
  if (!body || open.drawn?.callId !== callId || open.drawn?.tab !== open.tab) return null
  const active = document.activeElement
  let focus = null
  if (active && active !== body && body.contains(active) && active.className) {
    const selector = '.' + [...active.classList].map((name) => window.CSS.escape(name)).join('.')
    const same = [...body.querySelectorAll(selector)]
    focus = { selector, index: same.indexOf(active) }
  }
  return { top: body.scrollTop, focus }
}

function restoreView(kept, body) {
  if (!kept) return
  body.scrollTop = kept.top
  const target = kept.focus ? body.querySelectorAll(kept.focus.selector)[kept.focus.index] : null
  if (target && !target.disabled) target.focus({ preventScroll: true })
}

function jumpToChapter(startMs) {
  const heading = root.querySelector(`[data-chapter="${startMs}"]`)
  if (!heading) return
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  heading.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
  heading.focus({ preventScroll: true })
  heading.classList.add('is-found')
  setTimeout(() => heading.classList.remove('is-found'), 1800)
}

export function writesAutomatically() {
  return settings.get('autoMinutes') !== false
}
