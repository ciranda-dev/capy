import * as bus from '../bus.js'
import * as events from '../events.js'
import { t } from '../i18n.js'
import { icon } from './icons.js'
import { fitLabel } from './fit.js'
import { avatar, setPhoto, lookOf, LOOKS } from './avatar.js'
import { attempt, each, listOf, report, safely, textOf } from '../safe.js'
import { brokenItem } from './broken.js'
import * as privacy from '../privacy.js'
import { onMe } from '../me.js'
import { mayReportPerson } from '../report-rules.js'
import { openReportAbuse } from './report-abuse.js'
import { modal, shellOf, button, el } from './trust-modal.js'
import {
  personLine,
  chipsOf,
  presenceOf,
  alsoIn,
  dot,
  ROLE_ACTIONS,
  roleName,
  roleLine
} from './person-lines.js'
import { showInviteQr, inviteChip, qrMark, qrSvg } from './invite-qr.js'
import { shownStatus, untilLabel } from '../status.js'

export { showInviteQr, inviteChip, qrMark, qrSvg }

let contacts = []

const listeners = new Set()

export function cleanContact(raw) {
  if (!raw || typeof raw !== 'object') throw new TypeError('a contact is not an object')
  return {
    ...raw,
    key: textOf(raw.key, 300),
    tag: textOf(raw.tag, 20),
    name: textOf(raw.name, 100),
    look: Number.isInteger(raw.look) ? raw.look : undefined,
    presence: textOf(raw.presence, 20),
    blocked: !!raw.blocked,
    rooms: each(listOf(raw.rooms), (room) => ({ ...room, name: textOf(room?.name, 100) })),
    grants: listOf(raw.grants).filter((role) => Object.hasOwn(ROLE_ACTIONS, role)),
    role: textOf(raw.role, 20),
    saved: !!raw.saved,
    state: ['mutual', 'sent', 'asked'].includes(raw.state) ? raw.state : null,
    nickname: textOf(raw.nickname, 100),
    orgs: listOf(raw.orgs)
      .map((org) => textOf(org, 100))
      .filter(Boolean),
    note: textOf(raw.note, 600),
    online: !!raw.online,
    adding: listOf(raw.adding).filter((id) => typeof id === 'string')
  }
}

bus.on(
  'contacts',
  safely((message) => {
    contacts = each(listOf(message?.contacts), cleanContact)
    for (const contact of contacts) setPhoto(contact.key, contact.photo)
    for (const fn of [...listeners]) attempt(() => fn(contacts))
  })
)

onMe((me) => {
  if (me) return bus.send('get-contacts')
  contacts = []
  for (const fn of [...listeners]) attempt(() => fn(contacts))
})

export function contactOf(key) {
  return contacts.find((contact) => contact.key === key) || null
}

export function onContacts(fn) {
  listeners.add(fn)
  bus.send('get-contacts')
  return () => listeners.delete(fn)
}

export function showPerson(
  raw,
  { roomId = null, roomName = null, banned = false, secure = false } = {}
) {
  let member
  try {
    member = cleanContact(raw)
  } catch (err) {
    report(err)
    const gone = modal(t("This part couldn't be shown."), [])
    gone.open()
    return
  }
  personCard(member, roomId, roomName, { banned: !!banned, secure: !!secure }).open()
}

let cards = 0

const ROOM_REQUESTS = new Set(['set-role', 'set-muted', 'set-banned'])

function personCard(first, roomId, roomName, here = { banned: false, secure: false }) {
  const id = 'trust-person-' + ++cards
  const shell = shellOf('set-modal trust-modal trust-modal--person')
  const { dialog } = shell
  dialog.setAttribute('aria-labelledby', id + '-name')
  dialog.setAttribute('aria-describedby', id + '-meta')
  const head = el('div', 'trust-person__head')
  const rows = el('div', 'trust-person__rows')
  const foot = el('div', 'actions trust-person__foot')
  const said = el('p', 'visually-hidden')
  said.setAttribute('role', 'status')
  dialog.append(head, rows, foot, said)

  let member = first
  let contact = contacts.find((other) => other.key === first.key) || null
  let waitRoom = false
  let focused = null
  let titles = new Map()
  let menu = null
  const drawn = { head: null, rows: null, foot: null }

  const person = () => {
    const role = member.role === 'owner' || member.owner ? 'owner' : member.role
    return {
      key: member.key,
      tag: member.tag,
      name: member.name,
      look: member.look,
      status: textOf(member.status, 100),
      clears: Number.isSafeInteger(member.clears) ? member.clears : 0,
      meeting: member.meeting === true || contact?.meeting === true,
      online: !!member.online,
      presence: member.presence,
      me: !!member.me,
      role: Object.hasOwn(ROLE_ACTIONS, role) || role === 'owner' ? role : 'member',
      grants: member.grants,
      runs: !!member.runs,
      muted: !!member.muted,
      banned: !!member.banned,
      blocked: contact ? contact.blocked : !!member.blocked,
      state: contact ? contact.state : undefined,
      rooms: listOf(contact?.rooms)
        .filter((room) => !roomId || textOf(room?.id, 200) !== roomId)
        .map((room) => room.name)
        .filter(Boolean)
    }
  }
  const PARTS = [
    [
      'head',
      head,
      'name tag look online presence status clears meeting role blocked banned muted rooms'
    ],
    ['rows', rows, 'name role grants runs muted banned'],
    ['foot', foot, 'me runs banned blocked state']
  ]
  const draw = (force = false) => {
    const p = person()
    for (const [part, element, fields] of PARTS) {
      const signature = JSON.stringify(fields.split(' ').map((field) => p[field]))
      if (!force && drawn[part] === signature) continue
      drawn[part] = signature
      try {
        if (part === 'head') drawHead(p)
        else if (part === 'rows') drawRows(p)
        else drawFoot(p)
      } catch (err) {
        report(err)
        element.replaceChildren(brokenItem('div', 'trust-person__row'))
      }
    }
    refocus()
  }

  dialog.addEventListener('focusin', (event) => {
    focused = event.target?.dataset?.focus || null
  })
  const refocus = () => {
    const active = document.activeElement
    if (!dialog.open || (active && active !== document.body && active !== dialog)) return
    const target = focused && dialog.querySelector(`[data-focus="${focused}"]`)
    if (target && !target.disabled) target.focus()
    else start()?.focus()
  }
  const start = () =>
    privacy.on()
      ? dialog.querySelector('[data-focus="close"]')
      : dialog.querySelector('.trust-person__name')

  const drawHead = (p) => {
    const heading = el('h2', 'trust-person__name')
    heading.id = id + '-name'
    heading.tabIndex = -1
    heading.dataset.focus = 'name'
    const who = el('span', 'trust-person__who', p.name || t('Unnamed'))
    who.dir = 'auto'
    heading.append(who, ...chipsOf(p))
    const meta = el('div', 'trust-person__meta')
    meta.id = id + '-meta'
    meta.append(el('span', 'trust-person__presence', presenceOf(p)))
    const shown = shownStatus(p)
    if (shown) {
      const status = el('span', 'trust-person__status', shown)
      status.dir = 'auto'
      meta.append(dot(), status)
    }
    if (p.status && p.clears > Date.now()) {
      meta.append(dot(), el('span', 'trust-person__until', untilLabel(p.clears)))
    }
    const face = avatar({
      key: p.key,
      name: p.name || p.tag,
      look: p.look,
      size: 56,
      online: p.online,
      status: p.presence,
      zoom: true
    })
    face.dataset.look = String(
      Number.isInteger(p.look) ? p.look % LOOKS.length : lookOf(p.name || p.tag)
    )
    face.dataset.focus = 'avatar'
    head.replaceChildren(face, heading, meta)
    const also = alsoIn(p.rooms)
    if (also) head.append(el('p', 'trust-person__also', also))
  }

  const drawRows = (p) => {
    closeRoles()
    const list = []
    if (roomId && p.banned) list.push(removedRow(p))
    else if (roomId) {
      list.push(roleRow(p))
      if (!p.me && (p.runs || p.muted)) list.push(postRow(p))
      if (mayReportPerson(here, p)) list.push(reportRow(p))
    }
    rows.replaceChildren(...list)
    rows.hidden = list.length === 0
    announce()
  }

  const drawFoot = (p) => {
    const start = el('div', 'actions__start trust-person__danger')
    if (roomId && p.runs && !p.banned) {
      const remove = button(t('Remove from room'), 'btn btn--danger trust-person__remove')
      remove.dataset.focus = 'remove'
      remove.addEventListener(
        'click',
        safely(() => confirmRemove(member, roomId, roomName))
      )
      start.append(remove)
    }
    const close = button(t('Close'), 'btn btn--quiet')
    close.dataset.focus = 'close'
    close.addEventListener('click', () => shell.close())
    foot.replaceChildren(start, ...contactActions(p), close)
  }

  const contactActions = (p) => {
    if (p.me || p.blocked || p.state === undefined || here.secure) return []
    const message = button(t('Message'), 'btn btn--primary')
    message.dataset.focus = 'message'
    message.addEventListener(
      'click',
      safely(() => {
        events.emit('message-contact', { key: member.key })
        shell.close()
      })
    )
    if (p.state === 'mutual') return [message]
    const add = button(
      p.state === 'asked' ? t('Accept') : p.state === 'sent' ? t('Request sent') : t('Add contact'),
      'btn'
    )
    add.dataset.focus = 'add'
    add.disabled = p.state === 'sent'
    add.addEventListener(
      'click',
      safely(() => {
        add.disabled = true
        bus.send('contact-save', { link: member.key })
      })
    )
    return [add, message]
  }

  const announce = () => {
    const now = new Map(
      [...rows.children].map((row) => [
        row.dataset.row,
        row.querySelector('.trust-person__title')?.textContent || ''
      ])
    )
    const news = [...now]
      .filter(([kind, title]) => titles.size > 0 && titles.get(kind) !== title)
      .map(([, title]) => title)
    titles = now
    if (news.length) said.textContent = news.join('. ')
  }

  const askRoom = (control, type, fields) => {
    waitRoom = true
    const box = control.closest('.trust-person__actions')
    for (const other of box ? box.querySelectorAll('button') : [control]) other.disabled = true
    bus.send(type, { roomId, key: member.key, ...fields })
  }

  const roleRow = (p) =>
    personLine({
      row: 'role',
      icon: p.role === 'owner' ? 'key' : 'users',
      title: roleName(p.role),
      sub: roleLine(p.role),
      actions: roleActions(listOf(p.grants))
    })

  const roleActions = (grants) => {
    if (grants.length === 1) {
      const [role] = grants
      const verb = button(t(ROLE_ACTIONS[role]), role === 'member' ? 'btn btn--quiet' : 'btn')
      verb.dataset.role = role
      verb.dataset.focus = 'role'
      verb.addEventListener(
        'click',
        safely(() => askRoom(verb, 'set-role', { role }))
      )
      return [verb]
    }
    if (grants.length === 0) return []
    const change = button('', 'btn trust-person__change')
    change.append(t('Change role'), icon('chevronDown'))
    change.setAttribute('aria-haspopup', 'menu')
    change.setAttribute('aria-expanded', 'false')
    change.dataset.focus = 'role'
    change.addEventListener(
      'click',
      safely(() => (menu ? closeRoles() : openRoles(change, grants)))
    )
    change.addEventListener(
      'keydown',
      safely((event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          openRoles(change, grants, event.key === 'ArrowUp' ? -1 : 0)
        } else if (event.key === 'Escape' && menu) {
          event.preventDefault()
          event.stopPropagation()
          closeRoles()
        }
      })
    )
    return [change]
  }

  const openRoles = (anchor, grants, at = 0) => {
    if (menu) return
    const list = el('div', 'menu trust-person__menu')
    list.id = id + '-roles'
    list.setAttribute('role', 'menu')
    list.setAttribute('aria-label', t('Change role'))
    for (const role of grants) {
      const item = button(t(ROLE_ACTIONS[role]), 'menu__item')
      item.setAttribute('role', 'menuitem')
      item.tabIndex = -1
      item.dataset.role = role
      item.dataset.focus = 'role'
      item.addEventListener(
        'click',
        safely(() => {
          closeRoles({ focus: true })
          askRoom(anchor, 'set-role', { role })
        })
      )
      list.append(item)
    }
    list.addEventListener('keydown', safely(onMenuKey))
    anchor.after(list)
    anchor.setAttribute('aria-expanded', 'true')
    anchor.setAttribute('aria-controls', list.id)
    menu = { list, anchor }
    dialog.addEventListener('pointerdown', onOutside, true)
    const items = [...list.children]
    items[(at + items.length) % items.length]?.focus()
  }
  const closeRoles = ({ focus = false } = {}) => {
    if (!menu) return
    const { list, anchor } = menu
    menu = null
    dialog.removeEventListener('pointerdown', onOutside, true)
    list.remove()
    anchor.setAttribute('aria-expanded', 'false')
    anchor.removeAttribute('aria-controls')
    if (focus && anchor.isConnected) anchor.focus()
  }
  const onOutside = (event) => {
    if (menu && !menu.list.contains(event.target) && !menu.anchor.contains(event.target)) {
      closeRoles()
    }
  }
  const onMenuKey = (event) => {
    if (!menu) return
    const items = [...menu.list.querySelectorAll('.menu__item')]
    const at = items.indexOf(document.activeElement)
    const go = (index) => {
      event.preventDefault()
      items[(index + items.length) % items.length]?.focus()
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeRoles({ focus: true })
    } else if (event.key === 'Tab') {
      closeRoles({ focus: true })
    } else if (event.key === 'ArrowDown') go(at + 1)
    else if (event.key === 'ArrowUp') go(at - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(items.length - 1)
  }

  const postRow = (p) => {
    const actions = []
    if (p.runs) {
      const label = fitLabel([t('Mute|chat'), t('Unmute|chat')])
      const mute = button('', 'btn trust-person__mute')
      mute.append(label.element)
      label.show(p.muted ? t('Unmute|chat') : t('Mute|chat'))
      mute.dataset.focus = 'mute'
      mute.addEventListener(
        'click',
        safely(() =>
          p.muted
            ? askRoom(mute, 'set-muted', { muted: false })
            : confirmMute(member, () => askRoom(mute, 'set-muted', { muted: true }))
        )
      )
      actions.push(mute)
    }
    return personLine({
      row: 'post',
      icon: 'message',
      title: p.muted ? t('Muted|chat') : t('Can post'),
      sub: p.muted
        ? t('Reads the room but can’t post in it until they’re unmuted.')
        : t('Reads the room and writes in it.'),
      actions
    })
  }

  const reportRow = (p) => {
    const send = button(t('Report|abuse'), 'btn trust-person__report')
    send.dataset.focus = 'report'
    send.addEventListener(
      'click',
      safely(() =>
        openReportAbuse({
          room: { id: roomId, name: roomName },
          key: p.key,
          name: p.name,
          message: null,
          returnFocus: send
        })
      )
    )
    return personLine({
      row: 'report',
      icon: 'alert',
      title: t('Report {name}', { name: p.name || t('Unnamed') }),
      sub: t('Only the room’s owner and admins see it'),
      actions: [send]
    })
  }

  const removedRow = (p) => {
    const actions = []
    if (p.runs) {
      const back = button(t('Let back in'), 'btn trust-person__back')
      back.dataset.focus = 'back'
      back.addEventListener(
        'click',
        safely(() => askRoom(back, 'set-banned', { banned: false }))
      )
      actions.push(back)
    }
    return personLine({
      row: 'removed',
      icon: 'x',
      tone: 'danger',
      title: t('Removed from this room'),
      sub: t(
        'They’re taken out of the room and can’t come back, even with the invite. What they wrote stays.'
      ),
      actions
    })
  }

  const offMembers = bus.on(
    'members',
    safely((message) => {
      if (!roomId || message?.roomId !== roomId || !Array.isArray(message.members)) return
      const now = message.members.find((other) => other?.key === member.key)
      if (!now || typeof now !== 'object') return
      member = cleanContact(now)
      const force = waitRoom
      waitRoom = false
      draw(force)
    })
  )
  const offContacts = onContacts((all) => {
    contact = all.find((other) => other.key === member.key) || null
    draw()
  })
  const offErrors = bus.on(
    'error',
    safely((message) => {
      if (message?.request === 'contact-save') return draw(true)
      if (!ROOM_REQUESTS.has(message?.request) || message.roomId !== roomId) return
      waitRoom = false
      draw(true)
    })
  )
  shell.onclose = () => {
    closeRoles()
    offMembers()
    offContacts()
    offErrors()
  }
  draw(true)
  return {
    open: () => shell.open(start())
  }
}

export function confirmRemove(person, roomId, roomName, onRemove = () => {}) {
  const name = textOf(person.name, 100) || '#' + textOf(person.tag, 20)
  const dialog = modal(
    roomName
      ? t('Remove {name} from {room}?', { name, room: textOf(roomName, 100) })
      : t('Remove {name} from this room?', { name }),
    [
      t(
        'They’re taken out of the room and can’t come back, even with the invite. What they wrote stays.'
      ),
      t('You can let them back in from their card.')
    ],
    'trust-modal--confirm',
    t('Cancel')
  )
  const remove = button(t('Remove from room'), 'btn btn--danger trust-confirm__remove')
  remove.addEventListener(
    'click',
    safely(() => {
      bus.send('set-banned', { roomId, key: person.key, banned: true })
      dialog.close()
      onRemove()
    })
  )
  dialog.actions.append(remove)
  dialog.open()
}

export function confirmMute(person, onMute) {
  const name = textOf(person.name, 100) || t('Unnamed')
  const dialog = modal(
    t('Mute {name} and delete all their messages in this room for everyone?', { name }),
    [t('This can’t be undone.'), t('People who already saved a copy outside Capy keep it.')],
    'trust-modal--confirm',
    t('Cancel')
  )
  const mute = button(t('Mute and delete'), 'btn btn--danger trust-confirm__mute')
  mute.addEventListener(
    'click',
    safely(() => {
      dialog.close()
      onMute()
    })
  )
  dialog.actions.append(mute)
  dialog.open()
}
