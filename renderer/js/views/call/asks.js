import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import * as status from '../../status.js'
import * as privacy from '../../privacy.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { tagOf } from '../../me.js'
import { chime } from '../../media/tones.js'
import { t } from '../../i18n.js'
import { attempt, listOf, safely } from '../../safe.js'
import { asksOf, createGate, joinModeOf, clockOf, KEPT_ROWS } from './ask-model.js'

const CALL_OVER = 3000

const waiting = new Map()
const mine = new Map()
const letInto = new Set()
const seen = new Map()
const expanded = new Set()
const lonely = new Map()
const deniedAt = new Map()
const listeners = new Set()
const gate = createGate()
let hooks = null

export function mountAsks(handlers) {
  hooks = handlers
  bus.on(
    'call-asks',
    safely(({ roomId, asks }) => {
      if (typeof roomId !== 'string') return
      const before = waiting.get(roomId) || []
      const now = performance.now()
      const list = asksOf(asks, before, now)
      const added = list.filter((row) => !before.some((old) => old.key === row.key))
      if (list.length === 0) waiting.delete(roomId)
      else waiting.set(roomId, list)
      const looked = seen.get(roomId)
      for (const key of looked || []) {
        if (!list.some((row) => row.key === key)) looked.delete(key)
      }
      for (const row of added) attempt(() => tell(roomId, row, now))
      emit({ roomId, kind: 'asks', added: added.map((row) => row.key) })
    })
  )
  bus.on(
    'call-ask',
    safely(({ roomId, asking = null, heard = false, answer = null, call = null }) => {
      if (typeof roomId !== 'string') return
      const said = {
        asking: answer === 'admit' ? null : asking,
        heard: heard === true,
        answer,
        call
      }
      if (answer === 'admit' && typeof call === 'string') letInto.add(roomId + ' ' + call)
      if (answer === 'deny') deniedAt.set(roomId, performance.now())
      mine.set(roomId, said)
      emit({ roomId, kind: 'mine', answer })
    })
  )
  const over = new Map()
  bus.on('call', ({ roomId, people, mine }) => {
    if (typeof roomId !== 'string') return
    clearTimeout(over.get(roomId))
    over.delete(roomId)
    if (listOf(people).length > 0 || listOf(mine).length > 0) return
    over.set(
      roomId,
      setTimeout(() => {
        over.delete(roomId)
        forgetRoom(roomId)
      }, CALL_OVER)
    )
  })
  bus.on('peers', ({ roomId, count }) => {
    if (typeof roomId !== 'string') return
    if (count > 0) lonely.set(roomId, null)
    else if (!lonely.get(roomId)) lonely.set(roomId, performance.now())
  })
}

export function onAsks(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function emit(change) {
  for (const fn of listeners) attempt(() => fn(change))
}

export function asksIn(roomId) {
  return waiting.get(roomId) || []
}

export function myAsk(roomId) {
  return mine.get(roomId) || null
}

export function letIn(roomId, callId) {
  return typeof callId === 'string' && letInto.has(roomId + ' ' + callId)
}

export function joinMode(roomId, now = performance.now()) {
  const holds = !!hooks && attempt(() => hooks.holds?.(roomId) === true, false)
  return joinModeOf({ holds, deniedAt: deniedAt.get(roomId) ?? null, now })
}

export function joinLabel(roomId, plain) {
  const { mode } = joinMode(roomId)
  if (mode === 'ask') return t('Ask to join')
  return mode === 'denied' ? null : plain
}

export function againLabel(roomId) {
  const { mode, left } = joinMode(roomId)
  return mode === 'denied' ? t('Ask again · {clock}', { clock: clockOf(left) }) : null
}

export function unlinkedSince(roomId) {
  return lonely.get(roomId) ?? null
}

export function ask(roomId) {
  mine.set(roomId, { asking: 'new', heard: false, answer: null, call: null })
  bus.send('ask-to-join', { roomId })
}

export function cancelAsk(roomId) {
  mine.set(roomId, { asking: null, heard: false, answer: null, call: null })
  bus.send('cancel-ask', { roomId })
}

export function answer(roomId, keys, admit) {
  const list = listOf(keys)
  if (list.length === 0) return
  bus.send('answer-asks', { roomId, keys: list, admit: admit === true })
  const left = asksIn(roomId).filter((row) => !list.includes(row.key))
  if (left.length === 0) waiting.delete(roomId)
  else waiting.set(roomId, left)
  emit({ roomId, kind: 'asks', added: [] })
}

export function unseen(roomId) {
  const looked = seen.get(roomId) || new Set()
  return asksIn(roomId).some((row) => !looked.has(row.key))
}

export function markSeen(roomId) {
  seen.set(roomId, new Set(asksIn(roomId).map((row) => row.key)))
}

function forgetRoom(roomId) {
  gate.forget(roomId)
  for (const id of [...letInto]) if (id.startsWith(roomId + ' ')) letInto.delete(id)
  seen.delete(roomId)
  expanded.delete(roomId)
  deniedAt.delete(roomId)
}

export function resetAsks() {
  waiting.clear()
  mine.clear()
  letInto.clear()
  seen.clear()
  expanded.clear()
  lonely.clear()
  deniedAt.clear()
  gate.clear()
}

function tell(roomId, row, now) {
  if (!hooks) return
  const person = hooks.who(roomId, row.key)
  const name = person.name || '#' + (person.tag || tagOf(row.key))
  if (hooks.inCall(roomId)) {
    if (!gate.chime(roomId, row.key, now)) return
    if (settings.get('sound') !== false && !status.busy()) chime('ask')
    hooks.announce?.(t('{name} wants to join', { name }))
    return
  }
  if (!gate.notify(roomId, row.call, row.key) || !window.bridge?.notify) return
  const busy = status.busy()
  if (settings.get('dnd') && !busy) return
  if ((settings.get('mutedRooms') || []).includes(roomId)) return
  const hidden = privacy.on()
  window.bridge.notify({
    roomId,
    lobby: true,
    title: hidden
      ? t('Someone wants to join a call')
      : t('{name} wants to join the call', { name }),
    body: hidden ? '' : t('{room} · call', { room: hooks.roomName(roomId) }),
    silent: busy || settings.get('sound') === false
  })
}

function nameOf(roomId, key) {
  const person = hooks ? hooks.who(roomId, key) : { key }
  return person.name || '#' + (person.tag || tagOf(key))
}

export function asksCard(roomId) {
  const list = asksIn(roomId)
  if (list.length === 0) return null
  const section = el('section', 'call-asks')
  section.setAttribute('aria-label', t('Waiting to join'))
  const head = el('header', 'call-asks__head')
  const title = el('span', 'call-asks__title')
  title.append(icon('users'), document.createTextNode(t('Waiting to join')))
  head.append(title, el('span', 'call-asks__count', String(list.length)))
  const rows = el('ol', 'call-asks__list')
  const open = expanded.has(roomId) || list.length <= KEPT_ROWS
  for (const row of open ? list : list.slice(0, KEPT_ROWS)) rows.append(askRow(roomId, row))
  if (!open) {
    const more = el('li', 'call-asks__more')
    const button = el(
      'button',
      'btn btn--sm btn--quiet',
      t('and {count} more', { count: list.length - KEPT_ROWS })
    )
    button.type = 'button'
    button.setAttribute('aria-expanded', 'false')
    button.addEventListener(
      'click',
      safely(() => {
        expanded.add(roomId)
        emit({ roomId, kind: 'asks', added: [] })
      })
    )
    more.append(button)
    rows.append(more)
  }
  section.append(head, rows)
  const foot = el('div', 'call-asks__foot')
  if (list.length > 1) {
    const all = el('button', 'btn btn--sm call-asks__all', t('Admit all'))
    all.type = 'button'
    all.addEventListener(
      'click',
      safely(() =>
        answer(
          roomId,
          list.map((row) => row.key),
          true
        )
      )
    )
    const holder = el('div')
    holder.append(all)
    foot.append(holder)
  }
  if (foot.childNodes.length > 0) section.append(foot)
  return section
}

function askRow(roomId, row) {
  const person = hooks ? hooks.who(roomId, row.key) : { key: row.key }
  const name = nameOf(roomId, row.key)
  const item = el('li', 'call-asks__row')
  item.dataset.ask = row.key
  const deny = el('button', 'btn btn--sm btn--quiet call-asks__deny', t('Deny'))
  deny.type = 'button'
  deny.setAttribute('aria-label', t('Deny {name}', { name }))
  deny.addEventListener(
    'click',
    safely(() => answer(roomId, [row.key], false))
  )
  const admit = el('button', 'btn btn--sm call-asks__admit', t('Admit'))
  admit.type = 'button'
  admit.setAttribute('aria-label', t('Admit {name}', { name }))
  admit.addEventListener(
    'click',
    safely(() => answer(roomId, [row.key], true))
  )
  const who = el('span', 'call-asks__who')
  who.append(el('span', 'call-asks__name', name))
  if (row.older) {
    who.append(
      el('span', 'call-asks__older', t('On an older Capy: it can’t ask, but you can let them in'))
    )
  }
  item.append(
    avatar({ key: row.key, name: person.name || tagOf(row.key), look: person.look ?? 0, size: 24 }),
    who,
    deny,
    admit
  )
  return item
}

export function asksChip(roomId, { onShow } = {}) {
  const list = asksIn(roomId)
  if (list.length === 0) return null
  const chip = el('div', 'shelf-chip call-asks-chip' + (unseen(roomId) ? ' is-new' : ''))
  chip.dataset.guest = 'asks'
  chip.setAttribute('role', 'group')
  const faces = el('span', 'call-asks-chip__faces')
  for (const row of list.slice(0, 2)) {
    const person = hooks ? hooks.who(roomId, row.key) : { key: row.key }
    faces.append(
      avatar({
        key: row.key,
        name: person.name || tagOf(row.key),
        look: person.look ?? 0,
        size: 22
      })
    )
  }
  if (list.length === 1) {
    const [row] = list
    const name = nameOf(roomId, row.key)
    const words = t('{name} wants to join', { name })
    chip.setAttribute('aria-label', words)
    const deny = el('button', 'btn btn--sm btn--quiet', t('Deny'))
    deny.type = 'button'
    deny.setAttribute('aria-label', t('Deny {name}', { name }))
    deny.addEventListener(
      'click',
      safely(() => answer(roomId, [row.key], false))
    )
    const admit = el('button', 'btn btn--sm', t('Admit'))
    admit.type = 'button'
    admit.setAttribute('aria-label', t('Admit {name}', { name }))
    admit.addEventListener(
      'click',
      safely(() => answer(roomId, [row.key], true))
    )
    chip.append(faces, el('span', 'shelf-chip__who', words), deny, admit)
    return chip
  }
  const words = t('{count} waiting to join', { count: list.length })
  chip.setAttribute('aria-label', words)
  const show = el('button', 'btn btn--sm', t('Show'))
  show.type = 'button'
  show.addEventListener(
    'click',
    safely(() => {
      markSeen(roomId)
      onShow?.()
    })
  )
  chip.append(faces, el('span', 'shelf-chip__who', words), show)
  return chip
}

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
