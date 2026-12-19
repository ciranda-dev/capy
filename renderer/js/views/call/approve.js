import * as bus from '../../bus.js'
import { t, lang } from '../../i18n.js'
import { getMe } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { fitLabel } from '../../ui/fit.js'
import { avatar } from '../../ui/avatar.js'
import { copyButton, canCopy } from '../../copy.js'
import { attempt, listOf, report, safely } from '../../safe.js'
import { aiNote } from '../../export.js'
import { Modal, modalHead, modalActions } from '../chat/modal.js'

const HEX = /^[0-9a-f]{64}$/
const ADDED = ['by', 'at', 'model', 'digest', 'approvedBy', 'approvedEarlier', 'mayApprove']

function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function wordsOf(minutes) {
  const sorted = (value) => {
    if (Array.isArray(value)) return value.map(sorted)
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, sorted(value[key])])
      )
    }
    return value
  }
  const own = { ...(minutes || {}) }
  for (const key of ADDED) delete own[key]
  return JSON.stringify(sorted(own))
}

export function sourceOf(shared, mine, picked) {
  if (!shared) return { kind: null, roomShown: false }
  if (!mine?.minutes || wordsOf(mine.minutes) === wordsOf(shared)) {
    return { kind: 'room', roomShown: true }
  }
  return { kind: 'choose', roomShown: picked === 'room' }
}

export function sourceRow(source, shared, { nameOf, picked, onPick }) {
  if (!source.kind) return null
  const row = el('div', 'notes-source')
  const me = getMe()?.key
  if (source.kind === 'room') {
    if (shared.by === me) {
      row.append(
        el('span', 'notes-source__text', t('The room’s minutes · written on your computer'))
      )
    } else {
      const badge = el('span', 'follow-ai')
      badge.append(
        icon('sparkle'),
        document.createTextNode(t('AI on {name}’s computer', { name: nameOf(shared.by) }))
      )
      row.append(badge, el('span', 'notes-source__text', t('The room’s minutes')))
    }
    return row
  }
  const seg = el('div', 'seg notes-source__seg')
  seg.setAttribute('role', 'radiogroup')
  seg.setAttribute('aria-label', t('Which minutes'))
  const choices = [
    ['mine', t('Yours')],
    ['room', t('The room’s')]
  ]
  for (const [value, label] of choices) {
    const button = el('button', 'seg__item', label)
    button.type = 'button'
    button.setAttribute('role', 'radio')
    const on = (picked === 'room') === (value === 'room')
    button.setAttribute('aria-checked', String(on))
    button.tabIndex = on ? 0 : -1
    button.dataset.value = value
    button.addEventListener(
      'click',
      safely(() => onPick(value))
    )
    button.addEventListener(
      'keydown',
      safely((event) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
        event.preventDefault()
        onPick(picked === 'room' ? 'mine' : 'room')
      })
    )
    seg.append(button)
  }
  row.append(seg)
  if (source.roomShown && shared.by !== me) {
    const badge = el('span', 'follow-ai')
    badge.append(
      icon('sparkle'),
      document.createTextNode(t('AI on {name}’s computer', { name: nameOf(shared.by) }))
    )
    row.append(badge)
  }
  return row
}

export function listNames(names) {
  try {
    return new Intl.ListFormat(lang === 'en' ? undefined : lang, {
      style: 'long',
      type: 'conjunction'
    }).format(names)
  } catch {
    return names.join(', ')
  }
}

function approvers(keys, nameOf) {
  const me = getMe()?.key
  return [...keys]
    .sort((a, b) => (a === me ? -1 : b === me ? 1 : 0))
    .map((key) => ({ key, name: key === me ? t('you') : nameOf(key) }))
}

export function approveBlock(roomId, callId, shared, { nameOf, lookOf, onApproved }) {
  if (!shared || typeof shared.digest !== 'string' || !HEX.test(shared.digest)) return null
  const me = getMe()?.key
  const by = listOf(shared.approvedBy).filter((key) => HEX.test(key))
  const earlier = listOf(shared.approvedEarlier).filter((key) => HEX.test(key) && !by.includes(key))
  const block = el('section', 'notes-approve')
  block.setAttribute('aria-label', t('Approval'))
  const people = approvers(by, nameOf)
  const who = el('p', 'notes-approve__who')
  if (people.length > 0) who.append(icon('checkCircle'))
  const words = el('span', 'notes-approve__names')
  if (people.length === 0) {
    words.textContent = t('Nobody approved these minutes yet')
  } else if (people.length === 1) {
    words.textContent = t('Approved by {name}', { name: people[0].name })
  } else if (people.length === 2) {
    words.textContent = t('Approved by {first} and {second}', {
      first: people[0].name,
      second: people[1].name
    })
  } else {
    words.textContent = t('Approved by {first}, {second} and {count} more', {
      first: people[0].name,
      second: people[1].name,
      count: people.length - 2
    })
  }
  if (people.length > 0) {
    words.setAttribute(
      'aria-label',
      t('Approved by {names}', { names: listNames(people.map((person) => person.name)) })
    )
  }
  who.append(words)
  block.append(who)
  if (people.length > 2) {
    const list = el('ul', 'notes-approve__list')
    list.hidden = true
    for (const person of people) {
      const item = el('li', 'notes-approve__person')
      item.append(
        avatar({ key: person.key, name: person.name, look: lookOf(person.key), size: 24 }),
        el('span', '', person.name)
      )
      list.append(item)
    }
    const more = el('button', 'btn btn--sm btn--quiet notes-approve__more', t('Show everyone'))
    more.type = 'button'
    more.setAttribute('aria-expanded', 'false')
    more.addEventListener(
      'click',
      safely(() => {
        list.hidden = !list.hidden
        more.setAttribute('aria-expanded', String(!list.hidden))
        more.textContent = list.hidden ? t('Show everyone') : t('Show fewer')
      })
    )
    block.append(more, list)
  }
  if (earlier.length > 0) {
    const names = listNames(approvers(earlier, nameOf).map((person) => person.name))
    block.append(
      el('p', 'notes-approve__earlier', t('{names} approved an earlier version', { names }))
    )
  }
  const mayApprove = shared.mayApprove === true
  block.append(
    el(
      'p',
      'notes-approve__sub',
      !mayApprove && !by.includes(me)
        ? t('You can’t approve while you’re muted in this room')
        : people.length > 0
          ? t('Their approval is signed and covers this text as it is here.')
          : t(
              'An approval is signed with your identity and seen by everyone in the room. It says you read these minutes as they are here.'
            )
    )
  )
  const actions = el('div', 'notes-approve__actions')
  if (me && by.includes(me)) {
    const mine = el('span', 'notes-approve__mine')
    mine.append(icon('check'), document.createTextNode(t('You approved')))
    actions.append(mine)
  } else if (mayApprove) {
    const approve = el('button', 'btn btn--primary notes-approve__btn', t('Approve'))
    approve.type = 'button'
    approve.addEventListener(
      'click',
      safely(() =>
        openApprove({
          roomId,
          callId,
          minutes: shared,
          author: shared.by === me ? null : nameOf(shared.by),
          onApproved
        })
      )
    )
    actions.append(approve)
  }
  if (actions.children.length > 0) block.append(actions)
  const note = el('p', 'notes-approve__note')
  note.append(
    icon('info'),
    el(
      'span',
      '',
      t(
        'People on a Capy before 1.0.21 or a phone before 0.0.11 don’t see approvals and can’t approve.'
      )
    )
  )
  block.append(note)
  return block
}

function minutesText(minutes, author) {
  const box = el('div', 'approve-dialog__text')
  box.tabIndex = 0
  box.setAttribute('role', 'region')
  box.setAttribute('aria-label', t('The room’s minutes'))
  const mark = el('p', 'approve-dialog__ai')
  mark.append(icon('sparkle'), el('span', '', aiNote(author)))
  box.append(mark)
  if (typeof minutes.summary === 'string' && minutes.summary.trim()) {
    box.append(el('p', 'approve-dialog__summary', minutes.summary.trim()))
  }
  const section = (title, list, line) => {
    const items = listOf(list)
    if (items.length === 0) return
    box.append(el('h3', 'approve-dialog__heading', title))
    const ul = el('ul', 'approve-dialog__list')
    for (const item of items) {
      const text = attempt(() => line(item), '')
      if (text) ul.append(el('li', '', text))
    }
    box.append(ul)
  }
  section(
    t('Agenda'),
    minutes.agenda,
    (a) => (a.covered ? '☑ ' : '☐ ') + String(a.title || '') + (a.summary ? ': ' + a.summary : '')
  )
  section(t('Decisions'), minutes.decisions, (text) => String(text))
  section(
    t('Action items'),
    minutes.actionItems,
    (a) =>
      String(a.task || '') + (a.owner ? ' — ' + a.owner : '') + (a.due ? ' (' + a.due + ')' : '')
  )
  section(t('Topics'), minutes.topics, (topic) => topic.title + ': ' + topic.summary)
  section(t('Open questions'), minutes.openQuestions, (text) => String(text))
  section(t('Next steps'), minutes.nextSteps, (text) => String(text))
  return box
}

export function shortDigest(digest) {
  return digest.slice(0, 8) + '…' + digest.slice(-4)
}

export function openApprove({ roomId, callId, minutes, author, onApproved = () => {} }) {
  try {
    drawApprove({ roomId, callId, minutes, author, onApproved })
  } catch (err) {
    report(err)
  }
}

function drawApprove({ roomId, callId, minutes, author, onApproved }) {
  const digest = minutes.digest
  const modal = new Modal({ label: t('Approve these minutes?'), onClose: () => stop() })
  modal.dialog.classList.add('approve-dialog')
  const text = minutesText(minutes, author)
  const error = el('p', 'input-hint is-invalid modal__error')
  error.setAttribute('role', 'alert')
  const cancel = el('button', 'btn btn--quiet', t('Cancel'))
  cancel.type = 'button'
  cancel.autofocus = true
  cancel.setAttribute('autofocus', '')
  cancel.addEventListener('click', () => modal.close())
  const label = fitLabel([t('Approve'), t('Approving…')])
  const approve = el('button', 'btn btn--primary approve-dialog__approve')
  approve.type = 'button'
  approve.append(label.element)
  let read = false
  let busy = false
  const paint = () => {
    const on = read && !busy
    if (on) approve.removeAttribute('aria-disabled')
    else approve.setAttribute('aria-disabled', 'true')
    approve.title = read ? '' : t('Read to the end first')
    approve.classList.toggle('is-busy', busy)
  }
  const reached = () => {
    if (read) return
    if (text.scrollTop + text.clientHeight >= text.scrollHeight - 2) {
      read = true
      paint()
    }
  }
  text.addEventListener('scroll', safely(reached))
  const line = el('p', 'approve-dialog__digest')
  line.title = t('The hash of the room’s minutes record. Your approval is tied to it.')
  line.append(
    el('span', 'approve-dialog__digest-label', t('Minutes digest')),
    el('span', 'mono approve-dialog__digest-value', shortDigest(digest))
  )
  if (canCopy()) line.append(copyButton(() => digest, { label: t('Copy'), text: true }))
  let offs = []
  let timer = null
  const stop = () => {
    for (const off of offs) off()
    offs = []
    clearTimeout(timer)
  }
  const done = () => {
    stop()
    modal.close()
    attempt(onApproved, null)
  }
  const failed = (reason) => {
    stop()
    busy = false
    label.show(t('Approve'))
    error.textContent = t('Couldn’t approve: {reason}', { reason })
    paint()
  }
  approve.addEventListener(
    'click',
    safely(() => {
      if (!read || busy) return
      busy = true
      error.textContent = ''
      label.show(t('Approving…'))
      paint()
      const me = getMe()?.key
      offs.push(
        bus.on('approvals', (message) => {
          if (message.roomId !== roomId) return
          const by = listOf(message.approvals?.[callId]?.by)
          if (me && by.includes(me)) done()
        }),
        bus.on('notes', (message) => {
          if (message.roomId !== roomId || message.callId !== callId) return
          if (me && listOf(message.minutes?.approvedBy).includes(me)) done()
        }),
        bus.on('error', (message) => {
          if (message.request !== 'approve-minutes' || message.roomId !== roomId) return
          const said = typeof message.message === 'string' ? message.message.slice(0, 300) : ''
          failed(said ? t(said) : t('Something went wrong. Try again.'))
        })
      )
      timer = setTimeout(() => failed(t('The room did not answer')), 20000)
      bus.send('approve-minutes', { roomId, callId, digest })
    })
  )
  paint()
  const form = el('div', 'modal__form approve-form')
  form.append(
    modalHead(
      t('Approve these minutes?'),
      t(
        'Your approval is signed with your identity and seen by everyone in the room. It says you read the room’s minutes of this call as they are here. It can’t be taken back.'
      )
    ),
    text,
    line,
    error,
    modalActions(cancel, approve)
  )
  modal.open(form)
  setTimeout(safely(reached), 0)
}
