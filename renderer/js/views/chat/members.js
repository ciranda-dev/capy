import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { h, iconButton, personAvatar } from './dom.js'
import { showPerson, onContacts } from '../../ui/trust.js'
import { presentMembers, chat, roomFace } from './state.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { addableTo, shownName } from '../../contact-sections.js'
import { attempt, each, report, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { orgOf } from '../../groups.js'
import { shownStatus } from '../../status.js'

let ui = null
let contacts = []

export function mountMembers(element, { close }) {
  const title = h('h2', { class: 'members__title' }, t('Members'))
  const count = h('span', { class: 'members__count' })
  const closeButton = iconButton('x', t('Close members'))
  const list = h('ul', { class: 'members__list', role: 'list' })
  const add = h(
    'button',
    { type: 'button', class: 'btn btn--sm members__add', hidden: true },
    icon('plus'),
    t('Add people')
  )
  add.addEventListener(
    'click',
    safely(() => openAddPeople(chat.current))
  )
  element.replaceChildren(
    h('div', { class: 'members__head' }, title, count, closeButton),
    list,
    add,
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
  ui = { element, count, list, add }
  onContacts((all) => {
    contacts = all
    if (!element.hidden) renderMembers(chat.current)
  })
}

function openAddPeople(room) {
  bus.send('get-contacts')
  const people = addableTo(contacts, room)
  if (people.length === 0) {
    ui.add.hidden = true
    return
  }
  const picked = new Set()
  const submit = h(
    'button',
    { type: 'submit', class: 'btn btn--primary', disabled: true },
    t('Add')
  )
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  const rows = new Map()
  for (const person of people) {
    const box = h('input', {
      type: 'checkbox',
      class: 'check',
      'aria-label': shownName(person) || '#' + person.tag
    })
    box.addEventListener('change', () => {
      if (box.checked) picked.add(person.key)
      else picked.delete(person.key)
      submit.disabled = picked.size === 0
    })
    const row = h(
      'li',
      {},
      h(
        'label',
        { class: 'member member--pick' },
        box,
        personAvatar({
          key: person.key,
          name: person.name || person.tag,
          look: person.look,
          size: 32,
          online: person.online,
          status: person.presence
        }),
        h('span', { class: 'member__name', dir: 'auto' }, shownName(person) || t('Unnamed'))
      )
    )
    rows.set(person.key, row)
  }
  const search = h('input', {
    class: 'input__control',
    type: 'search',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: t('Search people'),
    'aria-label': t('Search people')
  })
  const glass = icon('search')
  glass.classList.add('input__icon')
  const none = h('p', { class: 'members__note', role: 'status' })
  search.addEventListener(
    'input',
    safely(() => {
      const shown = new Set(addableTo(people, room, search.value).map((person) => person.key))
      for (const [key, row] of rows) row.hidden = !shown.has(key) && !picked.has(key)
      none.textContent = shown.size
        ? ''
        : t('No one matches “{query}”.', { query: search.value.trim() })
    })
  )
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
  })
  const modal = new Modal({ label: t('Add people') })
  cancel.addEventListener('click', () => modal.close())
  const form = h(
    'form',
    { class: 'modal__form' },
    modalHead(t('Add people'), roomFace(room).name),
    h('label', { class: 'input input--search members__search' }, glass, search),
    h('ul', { class: 'members__list members__picker', role: 'list' }, ...rows.values()),
    none,
    modalActions(cancel, submit)
  )
  form.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      if (picked.size === 0) return
      bus.send('contact-add-to-room', { roomId: room.id, keys: [...picked] })
      modal.close()
    })
  )
  modal.open(form)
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
  ui.add.hidden = addableTo(contacts, room).length === 0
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
      (member) => {
        const org = orgOf(room.id, member.key)
        return h(
          'li',
          {
            class: opens(member) ? 'member member--opens' : 'member',
            role: opens(member) ? 'button' : null,
            tabindex: opens(member) ? '0' : null,
            'aria-label': opens(member)
              ? org
                ? t('{name}, {org}', { name: member.name || member.tag, org })
                : member.name || member.tag
              : null,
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
              org ? h('span', { class: 'member__org', dir: 'auto' }, org) : null,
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
            h(
              'span',
              { class: 'member__status', dir: 'auto' },
              shownStatus(member) || presenceLine(member)
            )
          )
        )
      },
      () => brokenItem('li', 'member')
    )
  )
}

function presenceLine(member) {
  if (member.me) return member.online ? t('Shown as online') : t('Hidden')
  return member.online ? t('Online') : t('Not connected to you')
}
