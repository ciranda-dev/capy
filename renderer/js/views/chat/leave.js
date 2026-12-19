// Leaving a room, from its menu: a confirm that says what leaving does, and warns whoever runs the room when nobody else in it would (Keet warns its last admin). A secure room has no Leave: it ends with its call, or is erased
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { presentMembers } from './state.js'

export function confirmLeave(room) {
  const modal = new Modal({ label: t('Leave {room}', { room: room.name }) })
  // A destructive dialog: Cancel has the focus, never the danger button
  const cancel = h(
    'button',
    { type: 'button', class: 'btn btn--quiet', autofocus: true },
    t('Cancel')
  )
  const leave = h('button', { type: 'button', class: 'btn btn--danger' }, t('Leave room'))
  cancel.addEventListener('click', () => modal.close())
  leave.addEventListener('click', () => {
    bus.send('leave-room', { roomId: room.id })
    modal.close()
  })
  const notes = []
  if (lastToRun(room)) {
    notes.push(
      h(
        'p',
        { class: 'modal__note modal__note--warning', role: 'alert' },
        t(
          'Nobody would be left to run this room: nobody could remove people, mute them or end a call for everyone. Make someone an admin first, from their card in Members.'
        )
      )
    )
  }
  modal.open(
    h(
      'div',
      { class: 'modal__form modal__form--delete modal__form--leave' },
      modalHead(
        t('Leave {room}?', { room: room.name }),
        t(
          'It goes from your rooms, on all your devices, with what this device kept of it. The others see that you left. Someone can invite you back.'
        )
      ),
      ...notes,
      modalActions(cancel, leave)
    )
  )
}

// Whether you run the room (its owner or an admin) and nobody else still in it does
function lastToRun(room) {
  const people = presentMembers(room).filter((member) => !member.banned)
  const runs = (member) => member.role === 'owner' || member.role === 'admin'
  const me = people.find((member) => member.me)
  return !!me && runs(me) && !people.some((member) => !member.me && runs(member))
}
