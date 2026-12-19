// Reports: what the people of an open room reported, to its owner and admins, so whoever runs the room acts on it
// here too. Opened from the Room menu, only for the owner and the admins (whose devices alone open a report:
// capy-worker's reports.js seals each to theirs), and never in a secure room. A Members panel (.members) with a
// card a report: who reported whom and why, when, the member list's pill when the room muted or removed them
// since, the reporter's note whole, and the message as a quote while the room has it (Show in the room, Delete for
// everyone). The card's foot has Dismiss (it lets the report go on this computer only) and what this computer may
// still do about the person, as the members list says it (`runs`): Mute (which deletes all they wrote in the room,
// so it asks first) and Remove from room. The worker checks each again. Nothing says "No reports." before the
// worker answered: "Reading the reports…", and after LATE with no answer a way to ask again.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { h, iconButton, personAvatar } from './dom.js'
import { dayLabel, sinceOf, timeOf } from './format.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { lineNodes } from './codeblock.js'
import { runsRoom } from './state.js'
import { confirmMute, confirmRemove } from '../../ui/trust.js'
import { reasonLabel } from '../../ui/report-abuse.js'
import { each, listOf, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { TEXT } from '../../limits.js'

const LATE = 20000 // ms to wait for the worker's answer before saying so
const LONG_LINES = 6 // a message longer than this many lines, or LONG_CHARS, shows folded
const LONG_CHARS = 320
const SAID = 3000 // ms the screen reader's line keeps what a dismiss did

const found = new Map() // room id -> the reports the worker sent for it
const asked = new Set() // rooms whose reports were asked for once this session (primeReports)
const unfolded = new Set() // reports whose long message shows whole
const pending = new Map() // report id -> what was asked of it and isn't answered yet ('dismiss'…)
let ui = null
let room = null
let onCount = () => {}
let onClose = () => {}
let onJump = () => {}
let waiting = null // the timer of the answer being waited for
let late = null // the id of the room whose answer never came
let saidTimer = null

// Only what has a report's shape, as the worker sends it
function reportsIn(list) {
  return listOf(list).filter(
    (item) =>
      item &&
      typeof item === 'object' &&
      typeof item.id === 'string' &&
      typeof item.at === 'number' &&
      typeof item.reason === 'string' &&
      typeof item.note === 'string' &&
      typeof item.from?.key === 'string' &&
      typeof item.target?.key === 'string' &&
      (item.message === null || typeof item.message?.id === 'string')
  )
}

// How many reports a room has for you here (the Room menu says it)
export function reportCount(roomId) {
  return (found.get(roomId) || []).length
}

// close(): the panel goes; changed(roomId): a room's reports changed (the header's count);
// jumpTo(id): a message shown in the room
export function mountReports(element, { close, changed = () => {}, jumpTo = () => {} }) {
  onCount = changed
  onClose = close
  onJump = jumpTo
  const title = h('h2', { class: 'members__title' }, t('Reports'))
  const count = h('span', { class: 'members__count' })
  const closeButton = iconButton('x', t('Close reports'))
  const list = h('ul', { class: 'members__list reports__list', role: 'list' })
  const said = h('p', { class: 'visually-hidden', role: 'status' })
  element.replaceChildren(
    h('div', { class: 'members__head' }, title, count, closeButton),
    list,
    said,
    h(
      'p',
      { class: 'members__note' },
      t(
        'Only the room’s owner and admins see these, on the devices they had when each was sent, for about a month.'
      )
    )
  )
  closeButton.addEventListener('click', close)
  element.addEventListener(
    'keydown',
    safely((event) => {
      if (event.key === 'Escape') close()
    })
  )
  bus.on(
    'reports',
    safely((message) => {
      const roomId = message?.roomId
      if (typeof roomId !== 'string') return
      const before = found.get(roomId) || []
      const reports = reportsIn(message.reports)
      found.set(roomId, reports)
      if (late === roomId) late = null
      // a dismiss this computer asked for that the list no longer has: said to a screen reader
      const gone = before.some(
        (item) => pending.get(item.id) === 'dismiss' && !reports.some((one) => one.id === item.id)
      )
      for (const item of before) pending.delete(item.id)
      if (gone) say(t('Dismissed on this computer.'))
      onCount(roomId)
      if (room?.id === roomId) draw()
    })
  )
  // what the room did to someone (muted, removed) shows in their members frame first
  bus.on(
    'members',
    safely((message) => {
      if (message?.roomId !== room?.id) return
      let changed = false
      for (const [id, kind] of pending) {
        if (kind === 'person') changed = pending.delete(id) || changed
      }
      if (changed) draw()
    })
  )
  // what the worker refused: the card is as it was (chat.js says why)
  bus.on(
    'error',
    safely((message) => {
      const kinds = {
        'dismiss-report': 'dismiss',
        'delete-message': 'delete',
        'set-muted': 'person',
        'set-banned': 'person'
      }
      const kind = kinds[message?.request]
      if (!kind || !room || (message.roomId && message.roomId !== room.id)) return
      for (const [id, was] of pending) if (was === kind) pending.delete(id)
      draw()
    })
  )
  ui = { element, count, list, said, close: closeButton }
}

// The panel is on screen for a room: ask the worker for its reports
export function showReports(next) {
  room = next
  ask()
  renderReports(next)
  ui?.close.focus()
}

// A room you run, on screen: its reports are asked for once, so the Room menu's count is real
// before the panel opens (the worker sends them again whenever they change)
export function primeReports(next) {
  if (!next || next.secure || next.syncing || next.refused || !runsRoom(next)) return
  if (found.has(next.id) || asked.has(next.id)) return
  asked.add(next.id)
  bus.send('get-reports', { roomId: next.id })
}

export function renderReports(next) {
  room = next
  draw()
}

export function forgetReports(roomId) {
  found.delete(roomId)
  asked.delete(roomId)
}

// A log out leaves nothing of the old identity's reports
export function resetReports() {
  found.clear()
  asked.clear()
  unfolded.clear()
  pending.clear()
  late = null
}

function ask() {
  if (!room || room.secure || room.syncing || room.refused) return
  late = null
  asked.add(room.id)
  bus.send('get-reports', { roomId: room.id })
  // a worker that never answers leaves "Reading the reports…" for ever: say so, with a way to
  // ask again
  const roomId = room.id
  clearTimeout(waiting)
  if (found.has(roomId)) return
  waiting = setTimeout(
    safely(() => {
      if (found.has(roomId) || room?.id !== roomId) return
      late = roomId
      draw()
    }),
    LATE
  )
}

function say(text) {
  if (!ui) return
  clearTimeout(saidTimer)
  ui.said.textContent = text
  saidTimer = setTimeout(() => {
    if (ui) ui.said.textContent = ''
  }, SAID)
}

// A throw outside the rows keeps what the panel had (a line when it had none)
function draw() {
  if (!ui || !room || ui.element.hidden) return
  // the panel is for whoever runs an open room: it closes by itself once you don't
  if (room.secure || !runsRoom(room)) {
    onClose()
    return
  }
  const focus = focusState()
  try {
    drawList()
  } catch (err) {
    report(err)
    if (ui.list.children.length === 0) ui.list.append(brokenItem('li', 'members__empty'))
  }
  restoreFocus(focus)
}

function drawList() {
  const reports = found.get(room.id)
  if (!reports) {
    ui.count.textContent = ''
    if (late === room.id) {
      const again = h('button', { type: 'button', class: 'btn btn--sm' }, t('Try again'))
      again.addEventListener(
        'click',
        safely(() => {
          late = null
          draw()
          ask()
        })
      )
      ui.list.replaceChildren(
        h('li', { class: 'members__empty' }, t('Something went wrong. Try again.')),
        h('li', { class: 'reports__again' }, again)
      )
      return
    }
    ui.list.replaceChildren(h('li', { class: 'members__empty' }, t('Reading the reports…')))
    return
  }
  ui.count.textContent = String(reports.length)
  if (reports.length === 0) {
    ui.list.replaceChildren(h('li', { class: 'members__empty' }, t('No reports.')))
    return
  }
  ui.list.replaceChildren(
    ...each(
      reports,
      (item) => card(item),
      () => brokenItem('li', 'report')
    )
  )
}

// Where the focus was in the list before a redraw: which card, which of its controls, its place
function focusState() {
  const active = document.activeElement
  if (!active || !ui.list.contains(active)) return null
  const item = active.closest('li[data-id]')
  return {
    id: item?.dataset.id || null,
    focus: active.dataset?.focus || null,
    index: item ? [...ui.list.children].indexOf(item) : -1
  }
}

// …and where it goes after: the same control of the same card, else that card's Dismiss, else the
// Dismiss of the card now in its place (or the last one), else Close
function restoreFocus(state) {
  if (!state || ui.element.contains(document.activeElement)) return
  const usable = (node) => (node && !node.disabled ? node : null)
  const cards = [...ui.list.querySelectorAll('li.report[data-id]')]
  const same = state.id && cards.find((item) => item.dataset.id === state.id)
  const target =
    (same && state.focus && usable(same.querySelector(`[data-focus="${state.focus}"]`))) ||
    (same && usable(same.querySelector('[data-focus="dismiss"]'))) ||
    usable(
      cards[Math.min(Math.max(state.index, 0), cards.length - 1)]?.querySelector(
        '[data-focus="dismiss"]'
      )
    ) ||
    ui.close
  target.focus()
}

function card(item) {
  const members = room.members instanceof Map ? room.members : new Map()
  const member = members.get(item.target.key)
  const named = textOf(item.target.name, TEXT.contactName.max) || t('Unnamed')
  const from = textOf(item.from.name, TEXT.contactName.max) || t('Unnamed')
  const banned = !!(item.target.banned || member?.banned)
  const muted = !banned && !!(item.target.muted || member?.muted)
  // whether this computer may mute or remove them, as the worker's members list says it
  const runs = !!member?.runs
  const asked = pending.get(item.id) || null
  const person = { key: item.target.key, name: item.target.name || t('Unnamed'), tag: '' }

  const when = h(
    'time',
    {
      class: 'report__when',
      datetime: new Date(item.at).toISOString(),
      title: dayLabel(item.at) + ' · ' + timeOf(item.at)
    },
    sinceOf(item.at)
  )
  const meta = [h('span', { class: 'report__reason' }, reasonLabel(item.reason)), dot(), when]
  if (banned) meta.push(dot(), h('span', { class: 'member__you member__blocked' }, t('removed')))
  else if (muted) meta.push(dot(), h('span', { class: 'member__you member__muted' }, t('muted')))
  const head = h(
    'div',
    { class: 'report__head' },
    personAvatar({
      key: item.target.key,
      name: named,
      look: member?.look,
      photo: member?.photo,
      size: 32
    }),
    h(
      'div',
      { class: 'report__lines' },
      h(
        'p',
        { class: 'report__title' },
        item.message
          ? t('{from} reported a message by {name}', { from, name: named })
          : t('{from} reported {name}', { from, name: named })
      ),
      h('p', { class: 'report__meta' }, ...meta)
    )
  )
  const body = [head]
  if (item.note) {
    body.push(
      h(
        'p',
        { class: 'report__note', dir: 'auto' },
        '“' + textOf(item.note, TEXT.reportNote.max) + '”'
      )
    )
  }
  if (item.message) body.push(messageOf(item, asked))

  const dismiss = action(t('Dismiss'), 'btn btn--sm btn--quiet report__dismiss', 'dismiss', () => {
    if (pending.get(item.id) === 'dismiss') return
    pending.set(item.id, 'dismiss')
    bus.send('dismiss-report', { roomId: room.id, id: item.id })
    draw()
  })
  dismiss.title = t(
    'Takes it off the list on this computer. Other admins and your other devices keep it.'
  )
  const foot = [h('div', { class: 'actions__start' }, dismiss)]
  if (runs && !muted && !banned) {
    foot.push(
      action(t('Mute|chat'), 'btn btn--sm report__mute', 'mute', () =>
        confirmMute(person, () => {
          bus.send('set-muted', { roomId: room.id, key: item.target.key, muted: true })
          pending.set(item.id, 'person')
          draw()
        })
      )
    )
  }
  if (runs && !banned) {
    foot.push(
      action(t('Remove from room'), 'btn btn--sm report__remove', 'remove', () =>
        confirmRemove(person, room.id, room.name, () => {
          pending.set(item.id, 'person')
          draw()
        })
      )
    )
  }
  // what was asked and isn't answered yet: the asked one busy, the rest of the card still
  if (asked === 'dismiss') {
    dismiss.classList.add('is-busy')
    for (const button of foot.slice(1)) button.disabled = true
  }
  if (asked === 'person') for (const button of foot.slice(1)) button.disabled = true
  return h(
    'li',
    { class: 'report', dataset: { id: item.id } },
    ...body,
    h('div', { class: 'actions actions--tight report__actions' }, ...foot)
  )
}

// The reported message, as a quote: its words while this computer has them (six lines until Show
// all), or what became of it; and what belongs to it while it's there
function messageOf(item, asked) {
  const message = item.message
  const raw = message.deleted ? '' : textOf(message.text, TEXT.message.max)
  const quote = h('p', { class: 'report__quote', dir: 'auto' })
  const parts = [quote]
  if (message.deleted || !raw) {
    quote.classList.add('report__quote--gone')
    quote.textContent = message.deleted
      ? t('Message deleted')
      : message.arriving
        ? t('Edited. The new text is still arriving.')
        : t('This computer doesn’t have this message.')
  } else {
    if (raw.includes('`')) quote.append(...lineNodes(raw))
    else quote.textContent = raw
    const long = raw.split('\n').length > LONG_LINES || raw.length > LONG_CHARS
    if (long) {
      const open = unfolded.has(item.id)
      quote.classList.toggle('is-clamped', !open)
      const fold = h(
        'button',
        {
          type: 'button',
          class: 'btn btn--sm btn--quiet report__fold',
          'aria-expanded': String(open)
        },
        open ? t('Show less') : t('Show all')
      )
      fold.addEventListener(
        'click',
        safely(() => {
          const now = !unfolded.has(item.id)
          if (now) unfolded.add(item.id)
          else unfolded.delete(item.id)
          quote.classList.toggle('is-clamped', !now)
          fold.setAttribute('aria-expanded', String(now))
          fold.textContent = now ? t('Show less') : t('Show all')
        })
      )
      parts.push(fold)
    }
    // A report keeps the text as it was sent (the reporter's device sealed it, and this one
    // checked it against its author's own box); an edit after it is said, never hidden
    const notes = []
    if (message.editedSince === true) {
      notes.push(
        h(
          'span',
          {
            class: 'chip chip--warn report__edited',
            title: t(
              'The message was edited after this report. The report keeps the text as it was.'
            )
          },
          t('Edited since')
        )
      )
    }
    if (message.arriving === true) {
      notes.push(
        h('span', { class: 'report__snapshot' }, t('Edited. The new text is still arriving.'))
      )
    }
    if (message.snapshot === 'unchecked') {
      notes.push(
        h(
          'span',
          { class: 'report__snapshot' },
          t('As the reporter’s Capy saw it; edited again since')
        )
      )
    } else if (message.snapshot === 'refused') {
      notes.push(
        h('span', { class: 'report__snapshot' }, t('The reported text didn’t match the message'))
      )
    }
    if (notes.length > 0) parts.push(h('div', { class: 'report__notes' }, ...notes))
  }
  if (!message.deleted) {
    const row = []
    if (raw) {
      const show = action(
        t('Show in the room'),
        'btn btn--sm btn--quiet report__show',
        'show',
        () => onJump(message.id)
      )
      if (asked === 'delete') show.disabled = true
      row.push(show)
    }
    const remove = action(
      t('Delete for everyone'),
      'btn btn--sm btn--danger report__delete',
      'delete',
      () => {
        if (pending.get(item.id) === 'delete') return
        confirmDelete(item)
      }
    )
    if (asked === 'delete') remove.classList.add('is-busy')
    row.push(remove)
    parts.push(h('div', { class: 'actions actions--tight report__message-actions' }, ...row))
  }
  return h('blockquote', { class: 'report__message' }, ...parts)
}

function dot() {
  return h('span', { 'aria-hidden': 'true' }, '·')
}

function action(label, className, focus, run) {
  const button = h('button', { type: 'button', class: className, dataset: { focus } }, label)
  button.addEventListener('click', safely(run))
  return button
}

// Deleting the reported message asks first, as the message's own Delete for everyone does
function confirmDelete(item) {
  const roomId = room.id
  const modal = new Modal({ label: t('Delete this message') })
  // A destructive dialog: Cancel has the focus, never the danger button
  const cancel = h(
    'button',
    { type: 'button', class: 'btn btn--quiet', autofocus: true },
    t('Cancel')
  )
  const remove = h('button', { type: 'button', class: 'btn btn--danger' }, t('Delete for everyone'))
  cancel.addEventListener('click', () => modal.close())
  remove.addEventListener(
    'click',
    safely(() => {
      bus.send('delete-message', { roomId, messageId: item.message.id })
      pending.set(item.id, 'delete')
      modal.close()
      draw()
    })
  )
  const me = [...(room.members instanceof Map ? room.members.values() : [])].find(
    (member) => member?.me
  )
  const why =
    me?.owner || me?.role === 'owner'
      ? t('You own this room, so you can delete anyone’s message.')
      : t('You’re an admin here, so you can delete anyone’s message.')
  modal.open(
    h(
      'div',
      { class: 'modal__form modal__form--delete' },
      modalHead(
        t('Delete this message?'),
        t(
          'Everyone in the room sees “Message deleted” instead. Its key is thrown away, so no Capy can open it again; a copy someone saved outside Capy stays with them. This can’t be undone.'
        )
      ),
      h('p', { class: 'modal__note' }, why),
      modalActions(cancel, remove)
    )
  )
}
