// A room invite in a message: under its text, a card of the room with the name and photo the
// sender's device put in the message (workers/lib/invitecard.js), or a plain one. Join is the
// Join dialog's join; a room you're in opens instead.
import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { safely, textOf } from '../../safe.js'
import { h } from './dom.js'
import { chat, rooms } from './state.js'
import { joinFromCard, roomJoinedWith } from './newroom.js'

const INLINE_IMAGE = /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/
const MAX_IMAGE = 64 * 1024

// invite: { invite, secure, name?, photo?, room? } from the worker's view of the message
export function inviteCard(invite) {
  const photo =
    typeof invite.photo === 'string' &&
    invite.photo.length <= MAX_IMAGE &&
    INLINE_IMAGE.test(invite.photo)
      ? invite.photo
      : '../brand/capy-logo-gradient.svg'
  const thumb = h(
    'span',
    { class: 'link-card__thumb', 'aria-hidden': 'true' },
    h('img', { class: 'link-card__img', src: photo, alt: '' })
  )
  const kind = h(
    'span',
    { class: 'link-card__site invite-card__kind' },
    invite.secure ? [icon('lock'), t('Secure room')] : t('Room invite')
  )
  const name = h('span', { class: 'link-card__title' }, textOf(invite.name, 200) || t('Capy room'))
  const button = h('button', {
    type: 'button',
    class: 'btn btn--sm invite-card__join',
    dataset: { invite: invite.invite, room: textOf(invite.room, 200) }
  })
  button.addEventListener(
    'click',
    safely(() => {
      const room = roomOf(button)
      if (room) events.emit('open-room', { roomId: room.id })
      else joinFromCard(button.dataset.invite)
    })
  )
  paint(button)
  return h(
    'div',
    { class: 'link-card invite-card', role: 'group', 'aria-label': t('Room invite') },
    thumb,
    h('span', { class: 'link-card__body', dir: 'auto' }, kind, name),
    button
  )
}

// A join started or ended: every card on screen says so
export function syncInviteCards() {
  for (const button of document.querySelectorAll('.invite-card__join')) paint(button)
}

function paint(button) {
  const joining = chat.joining?.invite === button.dataset.invite
  button.disabled = joining
  button.textContent = joining ? t('Joining…') : roomOf(button) ? t('Open room') : t('Join room')
}

// The room the invite is of, when it is on your list
function roomOf(button) {
  const room = rooms.get(button.dataset.room || roomJoinedWith(button.dataset.invite))
  return room && room.name !== null ? room : null
}
