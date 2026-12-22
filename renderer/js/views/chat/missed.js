import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as ai from '../../ai.js'
import * as settings from '../../settings.js'
import { inACall } from '../../after-call.js'
import { request } from '../../request.js'
import { getMe, onMe } from '../../me.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { aiNotice } from '../../ui/ai-notice.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import { h } from './dom.js'
import { Modal } from './modal.js'
import { nameOf } from './state.js'
import { secureOf } from './secure.js'
import { report, safely, settle, textOf } from '../../safe.js'
import { missedOf, mayFollowUp, keyOf, factsOf, hasFacts, questionsOf } from './missed-plan.js'

const KEY = 'capy:missed:'
const KEPT = 40

const missed = new Map()
const drafts = new Map()
const listeners = new Set()
let asking = 0

function saved() {
  const me = getMe()?.key
  if (!me) return {}
  try {
    return JSON.parse(localStorage.getItem(KEY + me) || '{}') || {}
  } catch {
    return {}
  }
}

function keep(all) {
  const me = getMe()?.key
  if (!me) return
  const ids = Object.keys(all)
  while (ids.length > KEPT) delete all[ids.shift()]
  try {
    localStorage.setItem(KEY + me, JSON.stringify(all))
  } catch {}
}

function forget(gone) {
  for (const [callId, state] of [...missed]) if (gone(state)) missed.delete(callId)
}

onMe((me) => {
  if (me !== false) return
  missed.clear()
  drafts.clear()
})
function again(which) {
  for (const [callId, entry] of [...missed]) {
    if (which(entry)) summarize(callId, entry.key, entry.asked).catch(report)
  }
}

events.on('call-state', (state) => {
  if (!state) again((entry) => entry.phase === 'held')
})
ai.onStatus(() => {
  if (ai.hasModel('llm')) again((entry) => entry.phase === 'no-model')
})
for (const type of ['room-erased', 'room-left']) {
  bus.on(type, ({ roomId }) => {
    forget((entry) => entry.roomId === roomId)
    drafts.clear()
    const all = saved()
    for (const [callId, entry] of Object.entries(all)) {
      if (entry.roomId === roomId) delete all[callId]
    }
    keep(all)
  })
}
events.on('erase-here', ({ key }) => {
  forget(() => true)
  drafts.clear()
  try {
    localStorage.removeItem(KEY + key)
  } catch {}
})

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function changed(callId) {
  for (const fn of listeners) fn(callId)
}

async function factsFor(room, call) {
  const notes = await request(
    'get-notes',
    { roomId: room.id, callId: call.id },
    'notes',
    (message) => message.callId === call.id
  )
  const minutes = notes.minutes && typeof notes.minutes === 'object' ? notes.minutes : null
  const me = getMe()?.key
  const facts = factsOf({ recap: call.recap, minutes, me, nameOf: (key) => nameOf(room, key) })
  return { minutes, facts }
}

async function momentsFor(roomId, callId, minutes) {
  const ask = 'missed:' + ++asking
  const answer = await request(
    'get-moments',
    { roomId, callId, minutes: { openQuestions: minutes.openQuestions }, ask },
    'moments',
    (message) => message.callId === callId && message.ask === ask
  )
  return answer.moments
}

export function missedState(room, call) {
  if (secureOf(room.id) || missedOf(room.calls, getMe()?.key) !== call) return null
  const key = keyOf(call)
  const state = missed.get(call.id)
  if (state?.key === key) return state
  const kept = saved()[call.id]
  const known = !state && kept?.key === key
  const next = {
    callId: call.id,
    roomId: room.id,
    summary: '',
    sig: '',
    questions: [],
    ...(known ? kept : state),
    key,
    phase: known ? 'done' : 'reading',
    error: ''
  }
  missed.set(call.id, next)
  read(room, call, key)
  return next
}

function setMissed(callId, key, fields) {
  const state = missed.get(callId)
  if (state?.key !== key) return
  const next = { ...state, ...fields }
  missed.set(callId, next)
  if (next.phase === 'done') {
    const all = saved()
    delete all[callId]
    const { roomId, summary, sig, questions } = next
    keep({ ...all, [callId]: { roomId, key, summary, sig, questions } })
  }
  changed(callId)
}

async function read(room, call, key) {
  try {
    const { minutes, facts } = await factsFor(room, call)
    if (!hasFacts(facts)) return setMissed(call.id, key, { phase: 'nothing' })
    const moments = minutes ? await settle(momentsFor(room.id, call.id, minutes), null) : null
    setMissed(call.id, key, { facts, questions: questionsOf(minutes, moments) })
    await summarize(call.id, key)
  } catch (err) {
    report(err)
    if (missed.get(call.id)?.phase === 'reading') {
      setMissed(call.id, key, { phase: 'failed', error: textOf(err?.message, 300) })
    }
  }
}

async function summarize(callId, key, asked = false) {
  const state = missed.get(callId)
  if (state?.key !== key) return
  const { facts, sig: was } = state
  const sig = JSON.stringify(facts)
  if (sig === was) return setMissed(callId, key, { phase: 'done' })
  if (!asked && settings.get('autoMinutes') === false) {
    return setMissed(callId, key, { phase: 'idle' })
  }
  if (inACall()) return setMissed(callId, key, { phase: 'held', asked })
  if (!(await ai.ready('llm'))) return setMissed(callId, key, { phase: 'no-model', asked })
  setMissed(callId, key, { phase: 'writing' })
  try {
    const done = await ai.writeMissed(facts)
    setMissed(callId, key, { phase: 'done', summary: textOf(done?.summary, 2000), sig })
  } catch (err) {
    if (err?.cancelled) return setMissed(callId, key, { phase: 'idle' })
    report(err)
    setMissed(callId, key, { phase: 'failed', error: textOf(err?.message, 300) })
  }
}

export function retryMissed(callId) {
  const state = missed.get(callId)
  if (state?.facts) {
    summarize(callId, state.key, true).catch(report)
    return
  }
  missed.delete(callId)
  changed(callId)
}

export function canFollowUp(room, call) {
  return !secureOf(room.id) && mayFollowUp(call, getMe()?.key)
}

export function openFollowUp(room, call) {
  let closed = false
  let job = null
  const modal = new Modal({
    label: t('Follow-up'),
    onClose: () => {
      closed = true
      job?.cancel()
    }
  })
  modal.dialog.classList.add('prepare', 'follow-up')
  const close = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--quiet prepare__close',
      'aria-label': t('Close'),
      title: t('Close')
    },
    icon('x')
  )
  close.addEventListener(
    'click',
    safely(() => modal.close())
  )
  const head = h(
    'header',
    { class: 'prepare__head' },
    h(
      'div',
      { class: 'follow-up__eyebrow' },
      h('span', { class: 'prepare__eyebrow mono' }, t('FOLLOW-UP')),
      h('span', { class: 'prepare__tag mono' }, t('NOT SAVED · ONLY YOU SEE IT'))
    ),
    h('h2', { class: 'prepare__title' }, call.recap.title || call.minutes?.title || t('Call')),
    h('p', { class: 'prepare__sub' }, t('Edit it, then send it to {room}.', { room: room.name }))
  )
  const field = h('textarea', {
    class: 'input input--multi follow-up__text',
    rows: '12',
    'aria-label': t('Follow-up message')
  })
  field.value = drafts.get(call.id) || ''
  const note = h('span', { class: 'follow-up__limit' })
  const held = limitField(field, TEXT.message, note)
  const status = h('p', { class: 'follow-up__status', role: 'status' })
  const again = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Write it again'))
  const send = h('button', { type: 'button', class: 'btn btn--primary' }, t('Send to the room'))
  const actions = h('div', { class: 'actions follow-up__actions' }, again, send)

  function paint(text = '', writing = false) {
    status.textContent = text
    status.hidden = text === ''
    field.readOnly = writing
    again.disabled = writing
    send.disabled = writing || field.value.trim() === '' || !held.ok()
  }
  field.addEventListener(
    'input',
    safely(() => {
      drafts.set(call.id, field.value)
      paint()
    })
  )
  again.addEventListener('click', safely(write))
  send.addEventListener(
    'click',
    safely(() => {
      const text = field.value.trim()
      if (!text || !held.ok()) return
      bus.send('add-message', { roomId: room.id, text })
      drafts.delete(call.id)
      modal.close()
      toast(t('Follow-up sent'))
    })
  )

  async function write() {
    paint(t('Reading the call…'), true)
    try {
      const { facts } = await factsFor(room, call)
      if (closed) return
      if (!hasFacts(facts)) return paint(t('Nothing was marked in this call'))
      const ready = await ai.ready('llm')
      if (closed) return
      if (!ready) return paint(t('Download a model in Settings → Notes & AI to get a draft.'))
      paint(t('Writing it on this computer…'), true)
      job = ai.draftFollowUp(facts)
      const done = await job.promise
      if (closed) return
      field.value = String(done?.text || '').slice(0, TEXT.message.max)
      drafts.set(call.id, field.value)
      paint()
      field.focus()
    } catch (err) {
      if (!err?.cancelled) report(err)
      if (!closed) {
        paint(t("Couldn't write the draft: {error}", { error: t(textOf(err?.message, 300)) }))
      }
    }
  }

  modal.open(close, head, status, field, note, aiNotice('follow-up__notice'), actions)
  if (field.value) paint()
  else write()
}
