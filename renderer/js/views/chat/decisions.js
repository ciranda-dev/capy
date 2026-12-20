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
import { aiNotice } from '../../ui/ai-notice.js'
import * as register from '../../decision-register.js'

let ui = null
let room = null
let query = ''
let filter = ''
let editing = null
let asking = null
const found = new Map()
const LATE = 20000
let waiting = null
let late = null
let inCall = null

export function mountDecisions(element, { close }) {
  const title = h('h2', { class: 'members__title' }, t('Decisions'))
  const count = h('span', { class: 'members__count' })
  const closeButton = iconButton('x', t('Close decisions'))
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
    maxlength: String(TEXT.filter.max),
    placeholder: t('Search decisions…'),
    'aria-label': t('Search decisions')
  })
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
  onFound(safely(() => room && drawList()))
  register.onChange(() => room && drawList())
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

export function decisionsChanged(roomId, open) {
  if (open && room?.id === roomId) ask()
}

export function forgetDecisions(roomId) {
  found.delete(roomId)
}

export function resetDecisions() {
  found.clear()
  wantedCall = null
  query = ''
  filter = ''
  editing = null
}

function ask() {
  if (!room || room.secure) return
  late = null
  bus.send('get-decisions', { roomId: room.id })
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

function sendFor(type, callId, id, fields) {
  bus.send(type, { roomId: room.id, callId, id, ...fields })
}

function decisionOf(callId, id) {
  const group = found.get(room?.id)?.groups.find((one) => one.callId === callId)
  return listOf(group?.decisions).find((one) => one?.id === id) ?? null
}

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
            sendFor('edit-decision', group.callId, decision.id, { text: changed })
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
    h('span', { class: 'decision__name' }, mine ? t('You') : nameOf(room, decision.by))
  )
  const item = h(
    'li',
    { class: 'decision', dataset: { id: textOf(decision.id, 200) } },
    moment,
    h(
      'div',
      { class: 'decision__body' },
      words,
      by,
      stillTrue(group, decision),
      ...listOf(decision.replaces).map((one) => replacedLine(one)),
      ...listOf(decision.dissents).map((one) => dissentLine(one)),
      asking?.id === decision.id && askingField(group, decision),
      mine && conflicts(group, decision)
    )
  )
  const more = iconButton('more', t('More for this decision'), {
    class: 'btn btn--sm btn--icon btn--quiet decision__more'
  })
  more.addEventListener(
    'click',
    safely(() => showMenu(more, menuOf(group, decision, mine), { align: 'end' }))
  )
  item.append(more)
  return item
}

function menuOf(group, decision, mine) {
  const ask = (what) => () => {
    asking = { id: decision.id, what }
    drawList()
  }
  const send = (type, fields) => sendFor(type, group.callId, decision.id, fields)
  const dissented = listOf(decision.dissents).some((one) => one.by === getMe()?.key)
  return [
    mine && {
      label: t('Edit'),
      run: () => {
        editing = decision.id
        drawList()
      }
    },
    { label: t('Ask “Still true?” on a day…'), run: ask('due') },
    !mine && {
      label: dissented ? t('Change why I disagree…') : t('I disagree…'),
      run: ask('dissent')
    },
    dissented && {
      label: t('Take back my disagreement'),
      run: () => send('dissent-decision', { reason: '' })
    },
    mine && {
      label: t('Withdraw decision'),
      danger: true,
      run: () => send('withdraw-decision', {})
    }
  ].filter(Boolean)
}

function stillTrue(group, decision) {
  const review = decision.review
  if (!review) return null
  const who = nameOf(room, review.by)
  if (review.verdict === 'true') {
    return h(
      'p',
      { class: 'decision__review' },
      h('span', { class: 'chip chip--ok' }, t('Still true')),
      t('{name} checked it, {day}', { name: who, day: shortDay(review.at) })
    )
  }
  if (review.verdict === 'outdated') {
    const by = review.replacedBy && decisionOf(review.replacedBy.callId, review.replacedBy.id)
    return h(
      'p',
      { class: 'decision__review' },
      h('span', { class: 'chip chip--warn' }, t('No longer true')),
      by
        ? t('Replaced by “{text}”, said {name}', { text: textOf(by.text, 300), name: who })
        : t('Said {name}, {day}', { name: who, day: shortDay(review.at) })
    )
  }
  if (!review.due) return null
  const day = longDay(review.due)
  if (review.due > register.today()) {
    return h(
      'p',
      { class: 'decision__review' },
      h('span', { class: 'chip' }, icon('bell'), t('“Still true?” on {day}', { day }))
    )
  }
  const answer = (verdict, label) => {
    const button = h('button', { type: 'button', class: 'btn btn--sm' }, label)
    button.addEventListener(
      'click',
      safely(() => sendFor('review-decision', group.callId, decision.id, { verdict }))
    )
    return button
  }
  return h(
    'div',
    { class: 'decision__ask', role: 'group', 'aria-label': t('Still true?') },
    h(
      'p',
      { class: 'decision__ask-title' },
      icon('bell'),
      t('Is this still true? The room asked for {day}.', { day })
    ),
    h(
      'div',
      { class: 'decision__ask-actions' },
      answer('true', t('Still true')),
      answer('outdated', t('No longer true'))
    )
  )
}

function replacedLine({ callId, id }) {
  const old = decisionOf(callId, id)
  if (!old) return null
  return h(
    'p',
    { class: 'decision__note' },
    t('Replaces “{text}”', { text: textOf(old.text, 300) })
  )
}

function dissentLine(dissent) {
  const mine = dissent.by === getMe()?.key
  return h(
    'p',
    { class: 'decision__dissent' },
    h(
      'strong',
      { class: 'decision__name' },
      mine ? t('You disagree') : t('{name} disagrees', { name: nameOf(room, dissent.by) })
    ),
    ' ',
    textOf(dissent.reason, 300)
  )
}

function askingField(group, decision) {
  const send = (type, fields) => sendFor(type, group.callId, decision.id, fields)
  if (asking.what === 'due') {
    return dayField((due) => send('review-decision', { due }))
  }
  const mine = listOf(decision.dissents).find((one) => one.by === getMe()?.key)
  return editor(mine?.reason ?? '', (reason) => reason && send('dissent-decision', { reason }), {
    limit: TEXT.dissent,
    placeholder: t('Why do you disagree?'),
    label: t('Why you disagree')
  })
}

function dayField(save) {
  const tomorrow = register.today(new Date(Date.now() + 86400000))
  const input = h('input', {
    type: 'date',
    class: 'input input--sm decision__edit decision__day',
    min: tomorrow,
    value: tomorrow,
    'aria-label': t('The day the room asks “Still true?”')
  })
  let finished = false
  const finish = (keep) => {
    if (finished) return
    finished = true
    asking = null
    if (keep && input.value >= tomorrow) save(input.value)
    drawList()
  }
  input.addEventListener(
    'keydown',
    safely((event) => {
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
  return input
}

function conflicts(group, decision) {
  const cites = register.conflictsOf(room.id, group.callId, decision.id).filter((cite) => {
    const old = decisionOf(cite.callId, cite.id)
    return old && old.review?.verdict !== 'outdated'
  })
  if (cites.length === 0) return null
  const dismiss = () => register.dismissConflict(room.id, group.callId, decision.id)
  return h(
    'div',
    {
      class: 'decision__conflict',
      role: 'group',
      'aria-label': t('May contradict an earlier decision')
    },
    h(
      'p',
      { class: 'decision__conflict-title' },
      icon('sparkle'),
      t('May contradict an earlier decision')
    ),
    ...cites.map((cite) => {
      const at = clock(numberOf(cite.momentMs, 0))
      const moment = h(
        'button',
        {
          type: 'button',
          class: 'chip chip--btn chip--mono',
          title: t('Open the notes at this moment'),
          'aria-label': t('Open the notes at {time}', { time: at })
        },
        at
      )
      moment.addEventListener(
        'click',
        safely(() => openNotes(cite.callId, 'transcript', cite.momentMs, cite.id))
      )
      const replaces = h(
        'button',
        { type: 'button', class: 'btn btn--sm' },
        t('This one replaces it')
      )
      replaces.addEventListener(
        'click',
        safely(() => {
          sendFor('review-decision', cite.callId, cite.id, {
            verdict: 'outdated',
            replacedBy: group.callId + '/' + decision.id
          })
          dismiss()
        })
      )
      return h(
        'div',
        { class: 'decision__cite' },
        h('p', { class: 'decision__cite-text' }, '“' + textOf(cite.text, 300) + '”'),
        h(
          'p',
          { class: 'decision__cite-who' },
          moment,
          t('{name}, {day}', { name: nameOf(room, cite.by), day: shortDay(cite.startedAt) })
        ),
        replaces
      )
    }),
    h(
      'div',
      { class: 'decision__ask-actions' },
      h(
        'button',
        { type: 'button', class: 'btn btn--sm btn--quiet', onclick: safely(dismiss) },
        t('No conflict')
      )
    ),
    aiNotice()
  )
}

function editor(
  text,
  save,
  { limit = TEXT.decision, placeholder = t('What was decided?'), label = t('Decision') } = {}
) {
  const input = h('input', {
    type: 'text',
    class: 'input input--sm decision__edit',
    value: text,
    placeholder,
    'aria-label': label
  })
  const { wrap, held } = limitWrap(input, limit)
  let finished = false
  const finish = (keep) => {
    if (finished) return
    finished = true
    editing = null
    asking = null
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

function exportMenu(anchor) {
  if (!room || room.secure) return
  const narrowed = query.trim() !== '' || filter !== ''
  showMenu(
    anchor,
    [{ label: t('Save as Markdown…'), hint: narrowed ? t('all decisions') : null, run: save }],
    { align: 'end' }
  )
}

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

function longDay(day) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(lang, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  })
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
