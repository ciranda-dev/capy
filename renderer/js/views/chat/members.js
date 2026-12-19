import { t } from '../../i18n.js'
import { h, iconButton, personAvatar } from './dom.js'
import { showPerson } from '../../ui/trust.js'
import { presentMembers } from './state.js'
import { attempt, each, report, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

let ui = null

export function mountMembers(element, { close }) {
  const title = h('h2', { class: 'members__title' }, t('Members'))
  const count = h('span', { class: 'members__count' })
  const closeButton = iconButton('x', t('Close members'))
  const list = h('ul', { class: 'members__list', role: 'list' })
  element.replaceChildren(
    h('div', { class: 'members__head' }, title, count, closeButton),
    list,
    h(
      'p',
      { class: 'members__note' },
      t('Everyone here but the room’s owner came in with an invite.')
    )
  )
  closeButton.addEventListener('click', close)
  element.addEventListener(
    'keydown',
    safely((event) => {
      if (event.key === 'Escape') close()
    })
  )
  ui = { element, count, list }
}

export function renderMembers(room) {
  try {
    drawMembers(room)
  } catch (err) {
    report(err)
    if (ui && ui.list.children.length === 0) ui.list.append(brokenItem('li', 'members__empty'))
  }
}

function sortName(member) {
  return typeof member?.name === 'string' ? member.name : ''
}

function drawMembers(room) {
  if (!ui || !room) return
  const members = presentMembers(room)
    .filter((member) => member && typeof member === 'object')
    .sort(
      (a, b) =>
        Number(b.online) - Number(a.online) ||
        Number(b.me) - Number(a.me) ||
        attempt(() => sortName(a).localeCompare(sortName(b)), 0)
    )
  ui.count.textContent = String(members.length)
  if (members.length === 0) {
    ui.list.replaceChildren(
      h(
        'li',
        { class: 'members__empty' },
        t('Nobody has joined yet. Send the invite to bring people in.')
      )
    )
    return
  }
  const opens = (member) => !member.me && !room.secure
  ui.list.replaceChildren(
    ...each(
      members,
      (member) =>
        h(
          'li',
          {
            class: opens(member) ? 'member member--opens' : 'member',
            role: opens(member) ? 'button' : null,
            tabindex: opens(member) ? '0' : null,
            'aria-label': opens(member) ? member.name || member.tag : null,
            onclick: opens(member)
              ? safely(() =>
                  showPerson(member, {
                    roomId: room.id,
                    roomName: room.name,
                    banned: !!room.banned,
                    secure: !!room.secure
                  })
                )
              : null,
            onkeydown: opens(member)
              ? safely((event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return
                  event.preventDefault()
                  showPerson(member, {
                    roomId: room.id,
                    roomName: room.name,
                    banned: !!room.banned,
                    secure: !!room.secure
                  })
                })
              : null
          },
          personAvatar({
            key: member.key,
            name: member.name || member.tag,
            look: member.look,
            size: 36,
            online: member.online,
            status: member.presence,
            zoom: opens(member) ? 'pointer' : true
          }),
          h(
            'span',
            { class: 'member__text' },
            h(
              'span',
              { class: 'member__name' },
              member.name || t('Unnamed'),
              h('span', { class: 'member__tag mono' }, '#' + member.tag),
              member.me ? h('span', { class: 'member__you' }, t('you')) : null,
              member.owner ? h('span', { class: 'member__you member__owner' }, t('owner')) : null,
              member.role === 'admin'
                ? h('span', { class: 'member__you member__role' }, t('admin'))
                : null,
              member.role === 'moderator'
                ? h('span', { class: 'member__you member__role member__role--mod' }, t('moderator'))
                : null,
              member.blocked || member.banned
                ? h(
                    'span',
                    { class: 'member__you member__blocked' },
                    member.blocked ? t('blocked') : t('removed')
                  )
                : null,
              member.muted && !member.banned
                ? h('span', { class: 'member__you member__muted' }, t('muted'))
                : null
            ),
            h('span', { class: 'member__status' }, member.status || presenceLine(member))
          )
        ),
      () => brokenItem('li', 'member')
    )
  )
}

function presenceLine(member) {
  if (member.me) return member.online ? t('Shown as online') : t('Hidden')
  return member.online ? t('Online') : t('Not connected to you')
}
