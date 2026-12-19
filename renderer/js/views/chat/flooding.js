// A member whose writing this computer stopped taking in (workers/lib/refuse.js and guard.js): far more than
// anyone sends, or something that can't be read. The worker says so once a run (`writer-flooding` { roomId, key,
// reason, identity }) and only this device changed what it reads; the room goes on for everyone else. A quiet note
// in that room says it, above the composer like the room's other notes, with Dismiss; for the room's owner or an
// admin (`runs` on the member) it offers to remove them, its confirm first. Nothing here goes over the wire but
// that remove.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { confirmRemove } from '../../ui/trust.js'
import { h, iconButton } from './dom.js'
import { safely, textOf } from '../../safe.js'

const HEX = /^[0-9a-f]{64}$/
const REASONS = new Set(['flooding', 'bad-block'])
const MAX_PER_ROOM = 16 // what one room keeps of them: a few people at most, ever

const refused = new Map() // room id -> Map(writer key -> { key, identity, reason, dismissed })
let note = null
let current = null // the room on screen

// What the worker said, as data: a writer key and an identity of 64 hex characters (or none)
export function cleanFlood(raw) {
  if (!raw || typeof raw !== 'object') return null
  const roomId = textOf(raw.roomId, 200)
  const key = typeof raw.key === 'string' && HEX.test(raw.key) ? raw.key : null
  if (!roomId || !key) return null
  const identity = typeof raw.identity === 'string' && HEX.test(raw.identity) ? raw.identity : null
  const reason = REASONS.has(raw.reason) ? raw.reason : 'flooding'
  return { roomId, key, identity, reason }
}

// The note's element, and the bus it listens to (once)
export function mountFlooding() {
  note = h('div', { class: 'removed-note muted-note flood-note', hidden: true, role: 'status' })
  bus.on(
    'writer-flooding',
    safely((message) => {
      const flood = cleanFlood(message)
      if (!flood) return
      let room = refused.get(flood.roomId)
      if (!room) refused.set(flood.roomId, (room = new Map()))
      if (room.has(flood.key) || room.size >= MAX_PER_ROOM) return
      room.set(flood.key, { ...flood, dismissed: false })
      if (current?.id === flood.roomId) renderFlooding(current)
    })
  )
  return note
}

// The note for the room on screen: the first one not dismissed whose person is still in it
export function renderFlooding(room) {
  current = room
  if (!note) return
  const flood = room ? shownIn(room) : null
  note.hidden = !flood
  if (!flood) {
    note.replaceChildren()
    return
  }
  const member = flood.identity ? room.members.get(flood.identity) : null
  const name = member ? textOf(member.name, 100) || '#' + textOf(member.tag, 20) : null
  const dismiss = iconButton('x', t('Dismiss'), {
    class: 'btn btn--icon btn--quiet flood-note__close'
  })
  dismiss.addEventListener(
    'click',
    safely(() => {
      flood.dismissed = true
      renderFlooding(room)
    })
  )
  const actions = h('span', { class: 'actions actions--tight flood-note__actions' })
  if (member?.runs && !member.banned) {
    const remove = h(
      'button',
      { type: 'button', class: 'btn btn--sm flood-note__remove' },
      t('Remove {name} from the room', { name })
    )
    remove.addEventListener(
      'click',
      safely(() => confirmRemove(member, room.id, room.name))
    )
    actions.append(remove)
  }
  actions.append(dismiss)
  note.replaceChildren(
    icon('alert'),
    h('span', { class: 'flood-note__text', dir: 'auto' }, sentence(flood.reason, name)),
    actions
  )
}

function shownIn(room) {
  const floods = refused.get(room.id)
  if (!floods) return null
  for (const flood of floods.values()) {
    if (flood.dismissed) continue
    const member = flood.identity ? room.members.get(flood.identity) : null
    if (member && (member.banned || member.left)) continue // they're out already
    return flood
  }
  return null
}

function sentence(reason, name) {
  if (reason === 'bad-block') {
    return name
      ? t(
          'Capy stopped taking in what {name} sends in this room on this computer: something they sent can’t be read.',
          { name }
        )
      : t(
          'Capy stopped taking in what one device sends in this room on this computer: something it sent can’t be read.'
        )
  }
  // a fixed limit on how fast what they send comes (guard.js): by the times their own records carry,
  // which every device reads alike from the room's log, or as this device watches it arrive; no
  // comparison with what others send was made
  return name
    ? t(
        'Capy stopped taking in what {name} sends in this room on this computer: it came faster than Capy accepts.',
        { name }
      )
    : t(
        'Capy stopped taking in what one device sends in this room on this computer: it came faster than Capy accepts.'
      )
}

// A room left or erased: what was said of it goes too
export function forgetFlooding(roomId) {
  refused.delete(roomId)
}

// Test hook: start over
export function resetFlooding() {
  refused.clear()
  current = null
}
