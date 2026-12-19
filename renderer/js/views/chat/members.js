// The members panel, opened from the header: everyone who published a profile in the room,
// online first, with their tag and status, who owns the room (it made it, and can end a
// call for everyone) and who is an admin or a moderator. In an open room each other
// person opens their card (ui/trust.js): their role and the changes you may make to it,
// and whether they can post (no safety codes or blocking anywhere). A secure room
// keeps nothing, so no card; your own row opens none either.
// Who is muted there and who was removed say so; the card mutes, removes or lets back in,
// for whoever may; someone who left isn't listed (the room keeps them to name what they wrote).
// The card also reports them to the room's owner and admins.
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
    // keep what the panel had; an empty list gets a line saying so
    if (ui && ui.list.children.length === 0) ui.list.append(brokenItem('li', 'members__empty'))
  }
}

// A peer's name as text to sort by, whatever it sent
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
            status: member.presence, // the dot says how they are
            zoom: opens(member) ? 'pointer' : true // inside the row that opens their card, or alone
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
              // an admin or a moderator, named by the owner (an admin names moderators)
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

// Whether someone shows as online, as this device can know it: only their devices connected to
// this one say so ("Offline" is nothing it can tell: they may have their online status off, or be
// connected to others and not to you). For you, whether your online status is shown at all
function presenceLine(member) {
  if (member.me) return member.online ? t('Shown as online') : t('Hidden')
  return member.online ? t('Online') : t('Not connected to you')
}
