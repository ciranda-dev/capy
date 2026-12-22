import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { safely, textOf } from '../../safe.js'
import { h, personAvatar } from './dom.js'
import { contactOf, onContacts } from '../../ui/trust.js'
import { shownName } from '../../contact-sections.js'
import { getMe } from '../../me.js'
import { chat, rooms } from './state.js'
import { joinFromCard, roomJoinedWith } from './newroom.js'

const INLINE_IMAGE = /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/
const MAX_IMAGE = 64 * 1024

export function inviteCard(invite, actions = null) {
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
  const button = actions
    ? h('span', { class: 'actions invite-card__actions' }, ...actions)
    : joinButton(invite)
  return h(
    'div',
    { class: 'link-card invite-card', role: 'group', 'aria-label': t('Room invite') },
    thumb,
    h('span', { class: 'link-card__body', dir: 'auto' }, kind, name),
    button
  )
}

function joinButton(invite) {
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
  return button
}

export function contactCard(key, link = key) {
  const known = contactOf(key)
  const tag = key.slice(0, 4)
  const name = (known && shownName(known)) || t('Capy contact')
  const kind = h('span', { class: 'link-card__site' }, t('Contact') + ' · #' + tag)
  const body = h(
    'span',
    { class: 'link-card__body', dir: 'auto' },
    kind,
    h('span', { class: 'link-card__title' }, name)
  )
  const face = personAvatar({ key, name: known?.name || tag, look: known?.look, size: 40 })
  const action = h('button', {
    type: 'button',
    class: 'btn btn--sm contact-card__action',
    dataset: { contact: key }
  })
  action.addEventListener(
    'click',
    safely(() => {
      if (contactOf(key)?.state === 'mutual') return events.emit('message-contact', { key })
      action.disabled = true
      action.dataset.saving = 'true'
      action.textContent = t('Saving…')
      bus.send('contact-save', { link })
    })
  )
  paintContact(action)
  return h(
    'div',
    { class: 'link-card contact-card', role: 'group', 'aria-label': t('Contact') },
    face,
    body,
    action
  )
}

function paintContact(action) {
  const known = contactOf(action.dataset.contact)
  if (action.dataset.saving && !known?.saved) return
  const title = action.parentNode?.querySelector('.link-card__title')
  if (title && known) title.textContent = shownName(known) || t('Capy contact')
  action.hidden = action.dataset.contact === getMe()?.key || !!known?.blocked
  const state = known?.state ?? null
  action.disabled = state === 'sent'
  action.textContent =
    state === 'mutual'
      ? t('Message')
      : state === 'sent'
        ? t('Request sent')
        : state === 'asked'
          ? t('Accept')
          : t('Add contact')
}

function syncContactCards(settled = null) {
  for (const action of document.querySelectorAll('.contact-card__action')) {
    if (settled === true || settled === action.dataset.contact) delete action.dataset.saving
    paintContact(action)
  }
}

onContacts(safely(() => syncContactCards()))
bus.on(
  'error',
  safely((message) => {
    if (message?.request === 'contact-save') syncContactCards(message.key || true)
  })
)
bus.on(
  'contact-saved',
  safely((message) => syncContactCards(message?.key || true))
)

export function syncInviteCards() {
  for (const button of document.querySelectorAll('.invite-card__join')) paint(button)
}

function paint(button) {
  const joining = chat.joining?.invite === button.dataset.invite
  button.disabled = joining
  button.textContent = joining ? t('Joining…') : roomOf(button) ? t('Open room') : t('Join room')
}

function roomOf(button) {
  const room = rooms.get(button.dataset.room || roomJoinedWith(button.dataset.invite))
  return room && room.name !== null ? room : null
}
