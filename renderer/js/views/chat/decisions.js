// The Decisions log, opened from the header next to Tasks: what people marked as decided in the room's calls, meeting
// by meeting. Each decision belongs to the meeting it was made in (a scheduled meeting's occurrence, or an ad-hoc
// call), so the log is grouped by meeting and can be narrowed to one, or searched. A decision opens its call's notes
// at the moment it was marked. Everyone in a call marks one, or adds one the AI found (with a click); only its author
// edits it or withdraws it. The worker groups them (workers/lib/decisions.js); filtering and searching are done here,
// on what it sent. What the AI found and waits on this computer is said above the list, so an empty log never hides
// it. Export saves every decision of the room as Markdown, meeting by meeting, wherever the person picks.
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { getMe } from '../../me.js'
import { t, lang } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { clock } from '../call/insights.js'
import { h, iconButton, personAvatar } from './dom.js'
import { showMenu } from './popups.js'
import { nameOf } from './state.js'
import { attempt, each, listOf, numberOf, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { onChange as onFound } from '../../found.js'
import { waitingLine, preparingLine, onPreparing } from './found-waiting.js'
import { TEXT } from '../../limits.js'
import { limitWrap } from '../../ui/limit.js'
import { toast } from '../../ui/toast.js'
import { fileName, fileNameOf, decisionsMarkdown, saveText } from '../../export.js'

let ui = null
let room = null
let query = ''
let filter = '' // the meeting to show ('' for every one): a scheduled meeting's id, or a call's
let editing = null // the id of the decision whose words are being changed in place
const found = new Map() // room id -> the worker's answer: { groups, meetings }
const LATE = 20000 // ms to wait for the worker's answer before saying so
let waiting = null // the timer of the answer being waited for
let late = null // the id of the room whose answer never came
let inCall = null // the room whose call you are in (Mark a decision, from here)

export function mountDecisions(element, { close }) {
  const title = h('h2', { class: 'members__title' }, t('Decisions'))
  const count = h('span', { class: 'members__count' })
  const closeButton = iconButton('x', t('Close decisions'))
  // the room's decisions to a file, before Close; there only while the room has one
  const exportButton = iconButton('download', t('Export decisions'), {
    class: 'btn btn--sm btn--icon btn--quiet decisions__export',
    title: t('Export'),
    'aria-haspopup': 'menu',
    hidden: true
  })
  exportButton.addEventListener(
    'click',
    safely(() => exportMenu(exportButton))
  )
  const input = h('input', {
    class: 'input__control tasks__input',
    type: 'search',
    maxlength: String(TEXT.filter.max), // a filter, never sent: a plain cap
    placeholder: t('Search decisions…'),
    'aria-label': t('Search decisions')
  })
  // the standard's search field (a wrapper with the magnifier) and, for the meeting, the closed box of a select: it
  // opens the app's menu of the room's meetings
  const glass = icon('search')
  glass.classList.add('input__icon')
  const search = h('div', { class: 'input input--search decisions__search' }, glass, input)
  const chevron = icon('chevronDown')
  chevron.classList.add('input__chevron')
  const meeting = h(
    'button',
    {
      type: 'button',
      class: 'input input--select decisions__meeting',
      'aria-haspopup': 'menu',
      'aria-label': t('Show decisions of')
    },
    h('span', { class: 'input__value decisions__meeting-label' }),
    chevron
  )
  const list = h('div', { class: 'decisions__list' })
  element.replaceChildren(
    h('div', { class: 'members__head' }, title, count, exportButton, closeButton),
    h('div', { class: 'decisions__tools' }, search, meeting),
    list,
    h(
      'p',
      { class: 'members__note' },
      t('Marked in calls, or added from what the AI found. Only who added one can change it.')
    )
  )
  closeButton.addEventListener('click', close)
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !editing) close()
  })
  input.addEventListener(
    'input',
    safely(() => {
      query = input.value
      drawList()
    })
  )
  meeting.addEventListener(
    'click',
    safely(() => pickMeeting(meeting))
  )
  ui = { element, count, input, meeting, list, exportButton }
  events.on(
    'call-state',
    safely((state) => {
      inCall = state?.roomId || null
      if (room) drawList()
    })
  )
  // what the AI found in a call came, or was added or sent away, on this computer
  onFound(safely(() => room && drawList()))
  // …or is being looked for after a call, by itself
  onPreparing(() => room && drawList())
  bus.on(
    'decisions',
    safely((message) => {
      const { roomId, groups, meetings } = message || {}
      const objects = (items) => listOf(items).filter((item) => item && typeof item === 'object')
      found.set(roomId, { groups: objects(groups), meetings: objects(meetings) })
      if (late === roomId) late = null
      if (room?.id === roomId) attempt(applyWanted)
      if (room?.id === roomId) draw()
    })
  )
}

// The panel is on screen for a room: ask the worker for its decisions
export function showDecisions(next) {
  try {
    if (next !== room) {
      filter = ''
      editing = null
    }
    room = next
    draw()
    ask()
    ui?.input.focus()
  } catch (err) {
    report(err)
  }
}

// the log narrowed to one call's meeting, from that call's card in the room (once the worker's answer is here, if it
// isn't yet)
let wantedCall = null
export function showCallDecisions(callId) {
  wantedCall = typeof callId === 'string' ? callId : null
  attempt(applyWanted)
  draw()
}

function applyWanted() {
  if (!wantedCall || !room) return
  const data = found.get(room.id)
  if (!data) return
  const group = data.groups.find((one) => one?.callId === wantedCall)
  const meeting = group && data.meetings.find((one) => one?.filter === group.filter)
  wantedCall = null
  filter = meeting ? meeting.filter : ''
}

// Someone marked, changed or withdrew one: read the log again if it is on screen
export function decisionsChanged(roomId, open) {
  if (open && room?.id === roomId) ask()
}

export function forgetDecisions(roomId) {
  found.delete(roomId)
}

export function resetDecisions() {
  found.clear()
  query = ''
  filter = ''
  editing = null
}

function ask() {
  if (!room || room.secure) return
  late = null
  bus.send('get-decisions', { roomId: room.id })
  // a worker that never answers leaves "Reading…" for ever: say so, with a way to ask again
  const roomId = room.id
  clearTimeout(waiting)
  waiting = setTimeout(
    safely(() => {
      if (found.has(roomId) || room?.id !== roomId) return
      late = roomId
      drawList()
    }),
    LATE
  )
}

// Another room opened, or its people changed (a name, a photo)
export function renderDecisions(next) {
  try {
    const same = next === room
    room = next
    if (!same) {
      filter = ''
      editing = null
    }
    draw()
  } catch (err) {
    report(err)
  }
}

// A throw outside the rows keeps what the panel had (a line when it had none)
function draw() {
  try {
    drawAll()
  } catch (err) {
    report(err)
    keepList()
  }
}

function keepList() {
  if (ui && ui.list.children.length === 0) ui.list.append(brokenItem('div', 'members__empty'))
}

function drawAll() {
  if (!ui || !room) return
  const data = found.get(room.id)
  if (filter && !data?.meetings.some((one) => one.filter === filter)) filter = ''
  const one = data?.meetings.find((item) => item.filter === filter)
  ui.meeting.querySelector('.decisions__meeting-label').textContent = one
    ? meetingName(one)
    : t('All meetings')
  // always there, so the toolbar doesn't move when the log arrives
  ui.meeting.disabled = !data || data.meetings.length < 2
  drawList()
}

function drawList() {
  try {
    drawGroups()
  } catch (err) {
    report(err)
    keepList()
  }
}

// The AI's decisions waiting on this computer, for the room's calls: not those the room has
function aiWaiting(data) {
  return waitingLine(room, 'decision', (callId) => ({
    marks: listOf(data?.groups)
      .filter((group) => group && group.callId === callId)
      .flatMap((group) => listOf(group.decisions))
      .map((decision) => ({ kind: 'decision', text: textOf(decision?.text, 300) }))
  }))
}

function drawGroups() {
  if (!ui || !room) return
  const data = found.get(room.id)
  ui.exportButton.hidden = room.secure || exportGroups(data).length === 0
  // what is still being looked for, then what was found and waits
  const ai = [attempt(() => preparingLine(room), null), aiWaiting(data)].filter(Boolean)
  if (!data) {
    ui.count.textContent = ''
    if (late === room.id) {
      const again = h('button', { type: 'button', class: 'btn btn--sm' }, t('Try again'))
      again.addEventListener(
        'click',
        safely(() => {
          late = null
          drawList()
          ask()
        })
      )
      ui.list.replaceChildren(
        h('p', { class: 'members__empty' }, t('Something went wrong. Try again.')),
        again
      )
      return
    }
    ui.list.replaceChildren(
      ...[...ai, h('p', { class: 'members__empty' }, t('Reading the decisions…'))].filter(Boolean)
    )
    return
  }
  const words = fold(query).split(/\s+/).filter(Boolean)
  let total = 0
  const groups = each(
    data.groups,
    (group) => {
      if (filter && group.filter !== filter) return null
      const heading = fold(group.title || '')
      const decisions = listOf(group.decisions).filter((decision) => {
        if (!decision || typeof decision !== 'object') return false
        const text = fold(decision.text) + ' ' + heading
        return words.every((word) => text.includes(word))
      })
      if (decisions.length === 0) return null
      total += decisions.length
      return { ...group, decisions }
    },
    () => ({ broken: true })
  )
  ui.count.textContent = total === 1 ? t('1 decision') : t('{count} decisions', { count: total })
  if (groups.length === 0) {
    ui.list.replaceChildren(
      ...[
        ...ai,
        h(
          'p',
          { class: 'members__empty' },
          data.groups.length === 0
            ? t(
                'Nothing decided yet. In a call, press Decision (the flag) in the call’s bar, or add one the AI found.'
              )
            : t('No decisions match.')
        ),
        data.groups.length === 0 && markHere(),
        data.groups.length === 0 &&
          h(
            'p',
            { class: 'members__empty' },
            t('A decision the minutes mention is the AI’s words: it is here once someone adds it.')
          )
      ].filter(Boolean)
    )
    return
  }
  ui.list.replaceChildren(
    ...ai,
    ...each(
      groups,
      (group) => (group.broken ? brokenItem('div', 'decisions__group') : groupView(group)),
      () => brokenItem('div', 'decisions__group')
    )
  )
  ui.list.querySelector('.decision__edit')?.focus()
}

// while you are in this room's call, the empty log offers the mark itself: the call comes back with the box of a
// decision open, its moment taken at the click
function markHere() {
  if (!room || room.secure || inCall !== room.id) return null
  const button = h(
    'button',
    { type: 'button', class: 'btn decisions__mark' },
    icon('flag'),
    t('Mark a decision')
  )
  button.addEventListener(
    'click',
    safely(() => events.emit('call-mark', { roomId: room.id, kind: 'decision' }))
  )
  return button
}

function groupView(group) {
  const open = h(
    'button',
    { type: 'button', class: 'decisions__group-title', title: t('Open the notes of that meeting') },
    textOf(group.title, 300) || t('Call')
  )
  open.addEventListener(
    'click',
    safely(() => openNotes(group.callId, 'minutes'))
  )
  return h(
    'section',
    { class: 'decisions__group' },
    h(
      'header',
      { class: 'decisions__group-head' },
      open,
      h('span', { class: 'decisions__group-when mono' }, dayAndTime(group.startedAt))
    ),
    h(
      'ol',
      { class: 'decisions__items' },
      ...each(
        group.decisions,
        (one) => row(group, one),
        () => brokenItem('li', 'decision')
      )
    )
  )
}

function row(group, decision) {
  const me = getMe()
  const mine = !!me && decision.by === me.key
  const text = textOf(decision.text, 300)
  const time = clock(numberOf(decision.momentMs, 0))
  const moment = h(
    'button',
    {
      type: 'button',
      class: 'chip chip--btn chip--mono decision__moment',
      title: t('Open the notes at this moment'),
      'aria-label': t('Open the notes at {time}', { time })
    },
    time
  )
  moment.addEventListener(
    'click',
    safely(() => openNotes(group.callId, 'transcript', decision.momentMs, decision.id))
  )
  const words =
    editing === decision.id
      ? editor(text, (changed) => {
          if (changed !== decision.text) {
            bus.send('edit-decision', {
              roomId: room.id,
              callId: group.callId,
              id: decision.id,
              text: changed
            })
          }
        })
      : h(
          'p',
          { class: 'decision__text' + (text ? '' : ' decision__text--bare') },
          text || t('Decision at {time}', { time })
        )
  const member = room.members.get(decision.by) || (mine ? me : null)
  const by = h(
    'span',
    { class: 'decision__by' },
    personAvatar({
      key: decision.by,
      photo: member?.photo,
      name: member?.name || '#',
      look: member?.look ?? 0,
      size: 18
    }),
    // its own element, so the privacy screen hides the name and not the face's box
    h('span', { class: 'decision__name' }, mine ? t('You') : nameOf(room, decision.by))
  )
  const item = h(
    'li',
    { class: 'decision', dataset: { id: textOf(decision.id, 200) } },
    moment,
    h('div', { class: 'decision__body' }, words, by)
  )
  if (mine) {
    const more = iconButton('more', t('More for this decision'), {
      class: 'btn btn--sm btn--icon btn--quiet decision__more'
    })
    more.addEventListener(
      'click',
      safely(() =>
        showMenu(
          more,
          [
            {
              label: t('Edit'),
              run: () => {
                editing = decision.id
                drawList()
              }
            },
            {
              label: t('Withdraw decision'),
              danger: true,
              run: () =>
                bus.send('withdraw-decision', {
                  roomId: room.id,
                  callId: group.callId,
                  id: decision.id
                })
            }
          ],
          { align: 'end' }
        )
      )
    )
    item.append(more)
  }
  return item
}

// A text field in place of the words: Enter or leaving it saves, Esc puts it back. Past its 300 it stays in the
// field on Enter, its line saying by how much; leaving it puts the words back
function editor(text, save) {
  const input = h('input', {
    type: 'text',
    class: 'input input--sm decision__edit',
    value: text,
    placeholder: t('What was decided?'),
    'aria-label': t('Decision')
  })
  const { wrap, held } = limitWrap(input, TEXT.decision)
  let finished = false
  const finish = (keep) => {
    if (finished) return
    finished = true
    editing = null
    if (keep && held.ok()) save(input.value.trim())
    drawList()
  }
  input.addEventListener(
    'keydown',
    safely((event) => {
      if (event.key === 'Enter' && !held.ok()) return
      if (event.key === 'Enter') finish(true)
      if (event.key === 'Escape') {
        event.stopPropagation()
        finish(false)
      }
    })
  )
  input.addEventListener(
    'blur',
    safely(() => finish(true))
  )
  return wrap
}

// Every decision of the room, meeting by meeting, the newest meeting first as the worker groups
// them: the search and the meeting picked don't narrow the file, and the row says so while they do
function exportMenu(anchor) {
  if (!room || room.secure) return
  const narrowed = query.trim() !== '' || filter !== ''
  showMenu(
    anchor,
    [{ label: t('Save as Markdown…'), hint: narrowed ? t('all decisions') : null, run: save }],
    { align: 'end' }
  )
}

// The worker's groups as the file says them: the meeting's title (none for a call nobody
// scheduled or titled), when it began, and each decision's words, who marked it and when
function exportGroups(data) {
  const me = getMe()
  return listOf(data?.groups)
    .filter((group) => group && typeof group === 'object')
    .map((group) => ({
      title: textOf(group.title, 300),
      startedAt: numberOf(group.startedAt, 0),
      decisions: listOf(group.decisions)
        .filter((decision) => decision && typeof decision === 'object')
        .map((decision) => {
          const at = clock(numberOf(decision.momentMs, 0))
          const mine = !!me && decision.by === me.key
          return {
            text: textOf(decision.text, 300) || t('Decision at {time}', { time: at }),
            by: (mine && textOf(me.name, 200)) || nameOf(room, decision.by),
            at
          }
        })
    }))
    .filter((group) => group.decisions.length > 0)
}

async function save() {
  const groups = exportGroups(found.get(room?.id))
  if (!room || groups.length === 0) return
  const roomName = textOf(room.name, 200)
  try {
    await saveText(
      fileNameOf(t('{room} decisions', { room: fileName(roomName, '') }), 'md'),
      decisionsMarkdown({ room: roomName, at: Date.now(), groups })
    )
  } catch (err) {
    report(err)
    toast(t("Couldn't save"))
  }
}

function pickMeeting(anchor) {
  const data = found.get(room?.id)
  if (!data) return
  showMenu(anchor, [
    { label: t('All meetings'), run: () => choose('') },
    ...each(data.meetings, (one) => ({
      label: meetingName(one),
      hint: String(numberOf(one.count, 0)),
      run: () => choose(one.filter)
    }))
  ])
}

function choose(next) {
  filter = next
  draw()
}

// A scheduled meeting by its title; a call nobody scheduled by its title or its day
function meetingName(one) {
  if (typeof one.title === 'string' && one.title) return textOf(one.title, 200)
  return t('Call, {day}', { day: shortDay(one.startedAt) })
}

function openNotes(callId, tab, at, mark) {
  events.emit('open-notes', { roomId: room.id, callId, tab, at, mark })
}

function fold(text) {
  return String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

function shortDay(ms) {
  if (!Number.isFinite(ms)) return ''
  return new Date(ms).toLocaleDateString(lang, { month: 'short', day: 'numeric' })
}

function dayAndTime(ms) {
  if (!Number.isFinite(ms)) return ''
  const date = new Date(ms)
  return (
    shortDay(ms) + ' · ' + date.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  )
}
