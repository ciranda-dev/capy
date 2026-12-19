// The lines of a person's card: who they are, where, and their role
import { t } from '../i18n.js'
import { icon } from './icons.js'
import { el } from './trust-modal.js'

// `tone` 'danger' tints the tile (removed)
export function personLine({ row, icon: name, tone = '', title, sub, actions = [] }) {
  const element = el('div', 'trust-person__row trust-person__row--' + row)
  element.dataset.row = row
  const line = el('div', 'trust-person__line')
  const tile = el('span', 'set-tile')
  tile.dataset.tone = tone || '0'
  tile.setAttribute('aria-hidden', 'true')
  tile.append(icon(name))
  const info = el('div', 'trust-person__info')
  info.append(el('div', 'trust-person__title', title))
  if (sub) info.append(el('div', 'trust-person__sub', sub))
  line.append(tile, info)
  if (actions.length) {
    const box = el('div', 'actions trust-person__actions')
    box.append(...actions)
    line.append(box)
  }
  element.append(line)
  return element
}

export function chipsOf(p) {
  const chip = (kind, text) => el('span', 'member__you ' + kind, text)
  const chips = []
  if (p.role === 'owner') chips.push(chip('member__owner', t('owner')))
  if (p.role === 'admin') chips.push(chip('member__role', t('admin')))
  if (p.role === 'moderator') chips.push(chip('member__role member__role--mod', t('moderator')))
  if (p.blocked) chips.push(chip('member__blocked', t('blocked')))
  else if (p.banned) chips.push(chip('member__blocked', t('removed')))
  if (p.muted && !p.banned) chips.push(chip('member__muted', t('muted')))
  return chips
}

// "Offline" is nothing this device can know: they may have their online status off
export function presenceOf(p) {
  if (p.me) return p.online ? t('Shown as online') : t('Hidden')
  if (!p.online) return t('Not connected to you')
  if (p.presence === 'away') return t('Away')
  if (p.presence === 'busy') return t('Busy')
  return t('Online')
}

// "2 more" is a text of its own, so a language with plural forms says it right
export function alsoIn(names) {
  if (names.length === 0) return ''
  if (names.length === 1) return t('Also with you in {room}', { room: names[0] })
  if (names.length === 2) {
    return t('Also with you in {first} and {second}', { first: names[0], second: names[1] })
  }
  return t('Also with you in {first}, {second} and {more}', {
    first: names[0],
    second: names[1],
    more: t('{count} more|rooms', { count: names.length - 2 })
  })
}

export function dot() {
  const element = el('span', 'trust-person__dot', '·')
  element.setAttribute('aria-hidden', 'true')
  return element
}

export const ROLE_ACTIONS = {
  admin: 'Make admin',
  moderator: 'Make moderator',
  member: 'Remove role'
}

export function roleName(role) {
  if (role === 'owner') return t('Owner')
  if (role === 'admin') return t('Admin')
  if (role === 'moderator') return t('Moderator')
  return t('Member')
}

// as capy-worker's roles.js has it (`may`)
export function roleLine(role) {
  if (role === 'owner') return t('Made this room and runs it. Names admins and moderators.')
  if (role === 'admin') {
    return t(
      'Can delete anyone’s messages, mute or remove people, run calls and rename the room. Names moderators.'
    )
  }
  if (role === 'moderator') return t('Can delete anyone’s messages.')
  return t('Reads and posts like everyone here.')
}
