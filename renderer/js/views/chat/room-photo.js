// A room's picture, from its menu, as a rename goes: its owner or an admin (a secure room
// only its owner) picks a picture, which is cut to a small square WebP here (ui/photo.js, as a
// profile's photo), sees it as the room will look and saves it; or takes it off, and the room
// shows its letter again. Every member's list, header and invite show it, and the room's history
// says who changed it. An older app keeps the letter.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { toast } from '../../ui/toast.js'
import { squarePhoto, PICTURE_TYPES } from '../../ui/photo.js'
import { h, personAvatar } from './dom.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { roomLook } from './state.js'
import { mayRename } from './rename.js'

// px: a room's picture is shown at most at 52 (the header), so it starts smaller than a
// profile's, and the list the worker sends stays light
const SIZES = [256, 192, 128]

export const mayPicture = mayRename

export function pictureItems(room) {
  if (!room.photo) return [{ label: t('Set a picture'), run: () => pickPicture(room) }]
  return [
    { label: t('Change picture'), run: () => pickPicture(room) },
    { label: t('Remove picture'), run: () => send(room, null) }
  ]
}

function pickPicture(room) {
  const picker = h('input', { type: 'file', accept: PICTURE_TYPES, hidden: true })
  picker.addEventListener('change', async () => {
    const file = picker.files[0]
    picker.remove()
    if (!file) return
    try {
      confirmPicture(room, await squarePhoto(file, SIZES))
    } catch (err) {
      toast(err.message)
    }
  })
  picker.addEventListener('cancel', () => picker.remove())
  document.body.append(picker)
  picker.click()
}

function confirmPicture(room, photo) {
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  const save = h('button', { type: 'submit', class: 'btn btn--primary' }, t('Save'))
  const form = h(
    'form',
    { class: 'modal__form room-photo' },
    modalHead(t('Room picture'), t('Everyone in the room sees it in place of its letter.')),
    h(
      'div',
      { class: 'room-photo__preview' },
      personAvatar({
        photo: photo.url,
        name: room.name,
        look: roomLook(room),
        size: 96,
        zoom: true,
        kind: 'room'
      }),
      h('strong', { class: 'room-photo__name' }, room.name)
    ),
    modalActions(cancel, save)
  )
  const modal = new Modal({ label: t('Room picture') })
  cancel.addEventListener('click', () => modal.close())
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    send(room, photo.base64)
    modal.close()
  })
  modal.open(form)
}

function send(room, photo) {
  bus.send('set-room-photo', { roomId: room.id, photo })
}
