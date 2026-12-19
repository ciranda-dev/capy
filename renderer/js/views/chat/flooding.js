import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { confirmRemove } from '../../ui/trust.js'
import { h, iconButton } from './dom.js'
import { safely, textOf } from '../../safe.js'

const HEX = /^[0-9a-f]{64}$/
const REASONS = new Set(['flooding', 'bad-block'])
const MAX_PER_ROOM = 16

const refused = new Map()
let note = null
let current = null

export function cleanFlood(raw) {
  if (!raw || typeof raw !== 'object') return null
  const roomId = textOf(raw.roomId, 200)
  const key = typeof raw.key === 'string' && HEX.test(raw.key) ? raw.key : null
  if (!roomId || !key) return null
  const identity = typeof raw.identity === 'string' && HEX.test(raw.identity) ? raw.identity : null
  const reason = REASONS.has(raw.reason) ? raw.reason : 'flooding'
  return { roomId, key, identity, reason }
}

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
    if (member && (member.banned || member.left)) continue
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
  return name
    ? t(
        'Capy stopped taking in what {name} sends in this room on this computer: it came faster than Capy accepts.',
        { name }
      )
    : t(
        'Capy stopped taking in what one device sends in this room on this computer: it came faster than Capy accepts.'
      )
}

export function forgetFlooding(roomId) {
  refused.delete(roomId)
}

export function resetFlooding() {
  refused.clear()
  current = null
}
