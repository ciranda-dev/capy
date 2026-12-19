// Renaming a room, from its menu: its owner or an admin (a secure room only its owner) gets a small dialog with
// the name it has now. Save goes once the name is a new one; Enter saves and Esc cancels. Every member's app shows
// the new name, and the room's history says who renamed it
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'

// Whether you may rename the room: you're its owner or an admin there (in a secure room the
// members list names only its owner), and it hasn't removed you. The worker checks it again
export function mayRename(room) {
  if (room.banned) return false
  const me = [...room.members.values()].find((member) => member.me)
  return !!me && (me.role === 'owner' || me.role === 'admin')
}

export function openRename(room) {
  const input = h('input', {
    class: 'input',
    id: 'rename-name',
    type: 'text',
    value: room.name,
    autocomplete: 'off',
    autofocus: true
  })
  // 64 at most, as at its creation, said near it and past it
  const limitLine = h('span', {})
  const held = limitField(input, TEXT.roomName, limitLine)
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  const save = h('button', { type: 'submit', class: 'btn btn--primary', disabled: true }, t('Save'))
  const form = h(
    'form',
    { class: 'modal__form' },
    modalHead(t('Rename room'), t('Everyone in the room sees the new name.')),
    h('label', { class: 'input-label', for: 'rename-name' }, t('Room name')),
    input,
    limitLine,
    modalActions(cancel, save)
  )
  const fresh = () => {
    const name = input.value.trim()
    return name && name !== room.name && held.ok() ? name : null
  }
  input.addEventListener('input', () => {
    save.disabled = !fresh()
  })
  const modal = new Modal({ label: t('Rename room') })
  cancel.addEventListener('click', () => modal.close())
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const name = fresh()
    if (!name) return
    bus.send('rename-room', { roomId: room.id, name })
    modal.close()
  })
  modal.open(form)
  setTimeout(() => input.select(), 0) // after the modal focuses it: typing replaces the name
}
