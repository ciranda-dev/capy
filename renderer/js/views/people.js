import * as bus from '../bus.js'
import * as events from '../events.js'
import * as router from '../router.js'
import { t, lang, onLanguage, keepTexts } from '../i18n.js'
import { icon } from '../ui/icons.js'
import { toast } from '../ui/toast.js'
import { fitLabel } from '../ui/fit.js'
import { onContacts, qrSvg, qrMark, inviteChip } from '../ui/trust.js'
import { modal, button, el } from '../ui/trust-modal.js'
import { presenceOf } from '../ui/person-lines.js'
import { brokenItem } from '../ui/broken.js'
import { limitField } from '../ui/limit.js'
import { TEXT } from '../limits.js'
import { contactKeyOf } from '../invite.js'
import { onOffers } from '../offers.js'
import { peopleSections, roomsFor, shownName } from '../contact-sections.js'
import { attempt, each, listOf, numberOf, report, safely, textOf, within } from '../safe.js'
import { h, personAvatar } from './chat/dom.js'
import { showMenu } from './chat/popups.js'
import { Modal, modalHead, modalActions } from './chat/modal.js'
import { inviteCard } from './chat/invitecard.js'
import { rooms, listedRooms, roomFace } from './chat/state.js'

const LISTED_MS = 30 * 1000
const REQUESTS = new Set([
  'set-contact',
  'contact-save',
  'contact-add-to-room',
  'contact-direct',
  'contact-offer-answer',
  'get-contacts'
])

let ui = null
let contacts = []
let offers = []
let loaded = false
let query = ''
const answering = new Set()
let requesting = null

export function mount(root) {
  const title = h('h1', {})
  const add = h('button', { type: 'button', class: 'btn btn--primary' })
  add.addEventListener(
    'click',
    safely(() => openAddContact())
  )
  const search = h('input', {
    class: 'input__control',
    type: 'search',
    autocomplete: 'off',
    spellcheck: 'false'
  })
  const glass = icon('search')
  glass.classList.add('input__icon')
  search.addEventListener(
    'input',
    safely(() => {
      query = search.value
      render()
    })
  )
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !search.value) return
    search.value = ''
    query = ''
    render()
  })
  const list = h('div', { class: 'people__list' })
  root.replaceChildren(
    h('header', { class: 'people__header' }, title, add),
    h(
      'div',
      { class: 'people__body' },
      h('label', { class: 'input input--search people__search' }, glass, search),
      list
    )
  )
  ui = { title, add, search, list }
  relabel()

  const shown = () => router.currentPane() === 'people'
  onContacts((all) => {
    contacts = all
    loaded = true
    if (shown()) render()
  })
  onOffers((all) => {
    offers = all
    if (shown()) render()
  })
  keepTexts(() => contacts.flatMap((contact) => [contact.name, contact.nickname]).filter(Boolean))
  onLanguage(
    safely(() => {
      relabel()
      if (shown()) render()
    })
  )
  router.onPane(
    safely((name) => {
      if (name === 'people') render()
    })
  )
  events.on('open-people', () => {
    bus.send('get-contacts')
    events.emit('sidebar', { restore: true })
    router.setPane('people')
    render()
    ui.search.focus()
  })
  events.on('add-contact', ({ link } = {}) => openAddContact(textOf(link, 300)))
  events.on('message-contact', ({ key } = {}) => {
    if (typeof key !== 'string') return
    const contact = contacts.find((one) => one.key === key)
    const room = listedRooms().find((one) => one.direct?.key === key)
    if (room) events.emit('open-room', { roomId: room.id })
    else if (contact?.state === 'mutual') bus.send('contact-direct', { key })
    else openMessageRequest(contact || { key, tag: key.slice(0, 4), name: '', nickname: '' })
  })
  wireWorker()
}

function wireWorker() {
  const open = (roomId) => {
    if (typeof roomId === 'string') whenListed(roomId, () => events.emit('open-room', { roomId }))
  }
  bus.on('contact-room', ({ roomId, key }) => {
    if (requesting?.key === key) requesting.done()
    open(roomId)
  })
  bus.on('contact-offer-answered', ({ id, roomId }) => {
    answering.delete(id)
    if (router.currentPane() === 'people') render()
    open(roomId)
  })
  bus.on('contact-saved', ({ key }) => {
    const now = contacts.find((contact) => contact.key === key)?.state
    toast(now === 'mutual' ? t('Added to your contacts') : t('Request sent'))
  })
  bus.on('contact-adds', ({ roomId, added, already }) => {
    if (typeof roomId !== 'string') return
    const names = (keys) =>
      new Intl.ListFormat(lang).format(
        listOf(keys).map((key) => {
          const contact = contacts.find((one) => one.key === key)
          return (contact && shownName(contact)) || '#' + textOf(key, 4)
        })
      )
    whenListed(roomId, (room) => {
      if (listOf(added).length) toast(t('Invite sent to {names}', { names: names(added) }))
      else if (listOf(already).length) {
        toast(t('Already in {room}: {names}', { room: roomFace(room).name, names: names(already) }))
      }
    })
  })
  bus.on('error', ({ request, message }) => {
    if (!REQUESTS.has(request)) return
    if (request === 'contact-direct' && requesting) return requesting.fail(t(textOf(message, 300)))
    if (request === 'contact-offer-answer') answering.clear()
    if (request === 'get-contacts') loaded = true
    else toast(t(textOf(message, 300)))
    if (router.currentPane() === 'people') render()
  })
}

function whenListed(roomId, fn) {
  const now = rooms.get(roomId)
  if (now && now.name !== null) return fn(now)
  const timer = setTimeout(() => off(), LISTED_MS)
  const off = bus.on(
    'rooms',
    safely(() => {
      const room = rooms.get(roomId)
      if (!room || room.name === null) return
      off()
      clearTimeout(timer)
      fn(room)
    })
  )
}

function relabel() {
  ui.title.textContent = t('People')
  ui.add.replaceChildren(icon('plus'), t('Add contact'))
  ui.search.placeholder = t('Search people')
  ui.search.setAttribute('aria-label', t('Search people'))
}

function render() {
  if (!ui) return
  try {
    keepFocus(draw)
  } catch (err) {
    report(err)
    attempt(() => ui.list.replaceChildren(brokenItem('div', 'people__empty')))
  }
}

function keepFocus(fn) {
  const focus = ui.list.contains(document.activeElement)
    ? document.activeElement.dataset.focus
    : null
  fn()
  if (focus) ui.list.querySelector(`[data-focus="${window.CSS.escape(focus)}"]`)?.focus()
}

function draw() {
  if (!loaded) {
    ui.list.replaceChildren(h('p', { class: 'people__note' }, t('Looking…')))
    return
  }
  const { contacts: mutual, sent, people, blocked } = peopleSections(contacts, query)
  const searching = query.trim() !== ''
  const parts = []
  const words = query.trim().toLowerCase()
  const asking = offers.filter((offer) => offer.from.name.toLowerCase().includes(words))
  if (asking.length) parts.push(section(t('Requests'), asking, offerRow))
  if (mutual.length) parts.push(section(t('Contacts'), mutual, contactRow))
  else if (!searching) parts.push(emptyState())
  if (sent.length) parts.push(section(t('Sent'), sent, sentRow))
  if (people.length) parts.push(section(t('People in your rooms'), people, personRow))
  if (blocked.length) parts.push(section(t('Blocked'), blocked, blockedRow))
  if (searching && parts.length === 0) {
    parts.push(
      h('p', { class: 'people__note' }, t('No one matches “{query}”.', { query: query.trim() }))
    )
  }
  ui.list.replaceChildren(...parts)
}

function section(title, list, row) {
  return h(
    'section',
    { class: 'people__group' },
    h(
      'h2',
      { class: 'people__group-title' },
      title,
      h('span', { class: 'mono' }, String(list.length))
    ),
    h(
      'ul',
      { class: 'people__rows', role: 'list' },
      ...each(list, row, () => brokenItem('li', 'person-row'))
    )
  )
}

function emptyState() {
  const add = h('button', { type: 'button', class: 'btn btn--primary' }, t('Add contact'))
  add.addEventListener(
    'click',
    safely(() => openAddContact())
  )
  return h(
    'div',
    { class: 'people__empty' },
    h('p', {}, t('No contacts yet. Add someone from a room, or share your contact link.')),
    add
  )
}

let rowId = 0

function row(person, line, actions, open = null) {
  const id = 'person-name-' + ++rowId
  for (const action of actions) action.setAttribute('aria-describedby', id)
  const name = shownName(person)
  const face = personAvatar({
    key: person.key,
    name: person.name || person.tag,
    look: person.look,
    size: 40,
    online: person.online,
    status: person.presence
  })
  const text = h(
    'span',
    { class: 'person-row__text' },
    h(
      'span',
      { class: 'person-row__name' },
      h('span', { id, dir: 'auto' }, name || t('Unnamed')),
      person.nickname && person.name
        ? h('span', { class: 'person-row__real', dir: 'auto' }, person.name)
        : h('span', { class: 'member__tag mono' }, '#' + person.tag)
    ),
    h('span', { class: 'person-row__line' }, line)
  )
  const main = open
    ? h(
        'button',
        { type: 'button', class: 'person-row__open', dataset: { focus: person.key + ':open' } },
        face,
        text
      )
    : h('span', { class: 'person-row__open' }, face, text)
  if (open) main.addEventListener('click', safely(open))
  return h(
    'li',
    { class: 'person-row' },
    main,
    h('span', { class: 'actions person-row__actions' }, ...actions)
  )
}

function act(label, kind, focus, run) {
  const element = h(
    'button',
    { type: 'button', class: 'btn btn--sm' + (kind ? ' ' + kind : ''), dataset: { focus } },
    label
  )
  element.addEventListener(
    'click',
    safely(() => {
      element.disabled = true
      run()
    })
  )
  return element
}

function answer(id, accept) {
  answering.add(id)
  bus.send('contact-offer-answer', { id, accept })
  render()
}

function offerRow(offer) {
  const { id, from } = offer
  if (offer.kind === 'room') {
    const decline = act(t('Decline'), 'btn--quiet', id + ':no', () => answer(id, false))
    const join = act(t('Join'), 'btn--primary', id + ':yes', () => answer(id, true))
    decline.disabled = join.disabled = answering.size > 0
    if (answering.has(id)) join.textContent = t('Joining…')
    return h(
      'li',
      { class: 'people__offer' },
      h(
        'span',
        { class: 'person-row__line', dir: 'auto' },
        t('{name} invited you', { name: from.name || '#' + from.key.slice(0, 4) })
      ),
      inviteCard(offer.invite, [decline, join])
    )
  }
  const known = contacts.find((contact) => contact.key === from.key)
  const person = known || {
    key: from.key,
    tag: from.key.slice(0, 4),
    name: from.name,
    nickname: ''
  }
  const ignore = act(t('Ignore'), 'btn--quiet', id + ':no', () => answer(id, false))
  if (offer.kind === 'contact') {
    const accept = act(t('Accept'), 'btn--primary', id + ':yes', () => answer(id, true))
    ignore.disabled = accept.disabled = answering.size > 0
    return row(person, t('Wants to add you as a contact'), [ignore, accept])
  }
  const state = known?.state ?? null
  const block = h(
    'button',
    { type: 'button', class: 'btn btn--sm btn--quiet', dataset: { focus: id + ':block' } },
    t('Block')
  )
  block.addEventListener(
    'click',
    safely(() => confirmBlock(person))
  )
  const reply = act(t('Reply'), 'btn--primary', id + ':yes', () => answer(id, true))
  const buttons = [block, ignore, reply]
  if (state !== 'mutual') {
    const label =
      state === 'sent' ? t('Request sent') : state === 'asked' ? t('Accept') : t('Add contact')
    const add = act(label, '', id + ':add', () => bus.send('contact-save', { link: from.key }))
    add.disabled = state === 'sent'
    buttons.splice(2, 0, add)
  }
  for (const one of [block, ignore, reply]) one.disabled = answering.size > 0
  const item = row(person, t('Message request'), buttons)
  item.classList.add('person-row--request')
  item
    .querySelector('.person-row__text')
    .append(h('span', { class: 'person-row__message', dir: 'auto' }, offer.text))
  return item
}

function sharedLine(contact) {
  const names = contact.rooms
    .filter((room) => room.id !== contact.direct)
    .map((room) => room.name)
    .filter(Boolean)
  if (names.length === 0) return new Intl.ListFormat(lang).format(contact.orgs)
  const shown =
    names.length > 3
      ? [...names.slice(0, 2), t('{count} more|rooms', { count: names.length - 2 })]
      : names
  return new Intl.ListFormat(lang).format(shown)
}

function lineOf(contact) {
  const adding = contact.adding.map((id) => rooms.get(id)).filter((room) => room?.name)
  if (adding.some((room) => room.dm)) return t('Conversation request sent')
  if (adding.length) return t('Invited to {room}', { room: roomFace(adding[0]).name })
  return contact.online ? presenceOf(contact) : sharedLine(contact) || presenceOf(contact)
}

function contactRow(contact) {
  const { key } = contact
  const message = act(t('Message'), '', key + ':message', () =>
    events.emit('message-contact', { key })
  )
  return row(contact, lineOf(contact), [message], () => openContact(key))
}

function personRow(contact) {
  const { key } = contact
  return row(contact, sharedLine(contact), [
    act(t('Message'), 'btn--quiet', key + ':message', () =>
      events.emit('message-contact', { key })
    ),
    act(t('Add contact'), '', key + ':add', () => bus.send('contact-save', { link: key }))
  ])
}

function sentRow(contact) {
  const { key } = contact
  return row(contact, t('Request sent'), [
    act(t('Cancel request'), 'btn--quiet', key + ':cancel', () =>
      bus.send('set-contact', { key, saved: false })
    )
  ])
}

function openMessageRequest(contact) {
  const name = shownName(contact) || '#' + contact.tag
  const dialog = new Modal({
    label: t('Message {room}', { room: name }),
    onClose: () => {
      requesting = null
    }
  })
  const text = h('textarea', {
    class: 'input person-detail__note',
    rows: 4,
    'aria-label': t('Message')
  })
  const limitLine = h('span', {})
  const held = limitField(text, TEXT.messageRequest, limitLine)
  const send = h('button', { type: 'submit', class: 'btn btn--primary' }, t('Send'))
  send.disabled = true
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  cancel.addEventListener('click', () => dialog.close())
  const error = h('p', { class: 'input-hint is-invalid modal__error', role: 'alert' })
  const ready = () => {
    send.disabled = !text.value.trim() || !held.ok() || text.disabled
  }
  text.addEventListener('input', () => {
    error.textContent = ''
    ready()
  })
  const form = h(
    'form',
    { class: 'modal__form' },
    modalHead(
      t('Message {room}', { room: name }),
      t('They get it as a message request. You can write more once they reply.')
    ),
    text,
    limitLine,
    error,
    modalActions(cancel, send)
  )
  form.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      if (send.disabled) return
      text.disabled = true
      ready()
      bus.send('contact-direct', { key: contact.key, text: text.value.trim() })
    })
  )
  requesting = {
    key: contact.key,
    done: () => dialog.close(),
    fail: (message) => {
      text.disabled = false
      error.textContent = message
      ready()
      text.focus()
    }
  }
  dialog.open(form)
}

function blockedRow(contact) {
  const { key } = contact
  return row(contact, '', [
    act(t('Unblock'), '', key + ':unblock', () => bus.send('set-contact', { key, blocked: false }))
  ])
}

function openContact(key) {
  const contact = contacts.find((one) => one.key === key)
  if (!contact) return
  const dialog = new Modal({ label: shownName(contact) || t('Unnamed') })
  const nickname = h('input', {
    class: 'input',
    id: 'contact-nickname',
    type: 'text',
    autocomplete: 'off',
    placeholder: contact.name
  })
  nickname.value = contact.nickname
  const nicknameLimit = h('span', {})
  const nicknameHeld = limitField(nickname, TEXT.contactName, nicknameLimit)
  const note = h('textarea', { class: 'input person-detail__note', id: 'contact-note', rows: 3 })
  note.value = contact.note
  const noteLimit = h('span', {})
  const noteHeld = limitField(note, TEXT.contactNote, noteLimit)
  const save = h('button', { type: 'submit', class: 'btn btn--primary', disabled: true }, t('Save'))
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  cancel.addEventListener('click', () => dialog.close())
  const ready = () => {
    const same = nickname.value.trim() === contact.nickname && note.value.trim() === contact.note
    save.disabled = same || !nicknameHeld.ok() || !noteHeld.ok()
  }
  nickname.addEventListener('input', ready)
  note.addEventListener('input', ready)
  ready()

  const message = h('button', { type: 'button', class: 'btn btn--primary' }, t('Message'))
  message.addEventListener(
    'click',
    safely(() => {
      dialog.close()
      events.emit('message-contact', { key })
    })
  )
  const places = roomsFor(contact, listedRooms())
  const add = h(
    'button',
    { type: 'button', class: 'btn', 'aria-haspopup': 'menu' },
    t('Add to room')
  )
  add.disabled = places.length === 0
  if (add.disabled) add.title = t('No open room to add them to')
  add.addEventListener(
    'click',
    safely(() =>
      showMenu(
        add,
        places.map((room) => ({
          label: roomFace(room).name,
          run: () => {
            dialog.close()
            bus.send('contact-add-to-room', { roomId: room.id, keys: [key] })
          }
        }))
      )
    )
  )
  const remove = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Remove contact'))
  remove.addEventListener(
    'click',
    safely(() => {
      dialog.close()
      bus.send('set-contact', { key, saved: false, nickname: '', note: '' })
    })
  )
  const block = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Block'))
  block.addEventListener(
    'click',
    safely(() => {
      dialog.close()
      confirmBlock(contact)
    })
  )
  const head = h(
    'div',
    { class: 'person-detail__head' },
    personAvatar({
      key,
      name: contact.name || contact.tag,
      look: contact.look,
      size: 56,
      online: contact.online,
      status: contact.presence
    }),
    h(
      'span',
      { class: 'person-detail__who' },
      modalHead(shownName(contact) || t('Unnamed'), presenceOf(contact)),
      h(
        'span',
        { class: 'person-detail__real', dir: 'auto' },
        [contact.nickname && contact.name, '#' + contact.tag, sharedLine(contact)]
          .filter(Boolean)
          .join(' · ')
      )
    )
  )
  const form = h(
    'form',
    { class: 'modal__form person-detail' },
    head,
    h('div', { class: 'actions person-detail__go' }, message, add),
    h('label', { class: 'input-label', for: 'contact-nickname' }, t('Nickname')),
    nickname,
    nicknameLimit,
    h('label', { class: 'input-label', for: 'contact-note' }, t('Note')),
    note,
    noteLimit,
    h('p', { class: 'input-hint' }, t('Only you see the nickname and note.')),
    modalActions(h('span', { class: 'actions__start' }, block, remove), cancel, save)
  )
  form.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      if (save.disabled) return
      bus.send('set-contact', { key, nickname: nickname.value.trim(), note: note.value.trim() })
      dialog.close()
    })
  )
  dialog.open(form)
}

function confirmBlock(contact) {
  const name = shownName(contact) || '#' + contact.tag
  const dialog = modal(
    t('Block {name}?', { name }),
    [t('You stop seeing their messages and requests, and they leave the rooms you run.')],
    'trust-modal--confirm',
    t('Cancel')
  )
  const go = button(t('Block'), 'btn btn--danger')
  go.addEventListener(
    'click',
    safely(() => {
      bus.send('set-contact', { key: contact.key, blocked: true })
      dialog.close()
    })
  )
  dialog.actions.append(go)
  dialog.open()
}

function openAddContact(prefill = '') {
  const dialog = modal(t('Add contact'), [], 'trust-modal--qr contact-add', null)
  const input = h('input', {
    class: 'input input--mono',
    type: 'text',
    placeholder: t('Paste a contact link or key'),
    'aria-label': t('Paste a contact link or key'),
    autocomplete: 'off',
    spellcheck: 'false'
  })
  input.value = prefill
  const hint = h('p', { class: 'input-hint', role: 'status' })
  const send = h('button', { type: 'submit', class: 'btn btn--primary' }, t('Add contact'))
  const check = () => {
    const key = contactKeyOf(input.value)
    const wrong = input.value.trim() !== '' && !key
    send.disabled = !key
    input.classList.toggle('is-invalid', wrong)
    hint.className = wrong ? 'input-hint is-invalid' : 'input-hint'
    hint.textContent = wrong ? t('That isn’t a contact link or key') : ''
    return key
  }
  input.addEventListener('input', check)
  const form = h(
    'form',
    { class: 'contact-add__form' },
    h('div', { class: 'contact-add__row' }, input, send),
    hint
  )
  form.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      if (!check()) return
      bus.send('contact-save', { link: input.value.trim() })
      dialog.close()
    })
  )
  check()
  const frame = el('div', 'contact-add__mine')
  dialog.body.append(form, h('h3', { class: 'contact-add__title' }, t('Your contact link')), frame)
  dialog.open()
  input.focus()
  showCard(dialog, frame)
}

function showCard(dialog, frame, request = 'get-contact-card') {
  drawCard(dialog, frame, request).catch((err) => {
    report(err)
    cardFailed(dialog, frame, t('Something went wrong. Try again.'), request)
  })
}

function cardFailed(dialog, frame, text, request) {
  frame.replaceChildren(el('p', 'trust-qr__wait', text))
  const again = button(t('Try again'), 'btn')
  again.addEventListener(
    'click',
    safely(() => showCard(dialog, frame, request))
  )
  dialog.actions.replaceChildren(again)
}

async function drawCard(dialog, frame, request = 'get-contact-card') {
  frame.replaceChildren(el('p', 'trust-qr__wait', t('Drawing the code…')))
  let offs = []
  const answered = new Promise((resolve) => {
    offs = [
      bus.on('contact-card', resolve),
      bus.on('error', (message) => message?.request === request && resolve(message))
    ]
  })
  bus.send(request)
  let card
  try {
    card = await within(answered, 20000, 'The contact card did not come')
  } finally {
    for (const off of offs) off()
  }
  if (card?.type === 'error') {
    cardFailed(dialog, frame, t(textOf(card.message, 300)), request)
    return
  }
  const link = textOf(card?.link, 400)
  const size = numberOf(card?.size, 0)
  const code = qrSvg(card)
  code.setAttribute('aria-label', t('QR code of your contact link'))
  attempt(() => qrMark(code, size), null)
  const box = el('div', 'trust-qr__card')
  box.dir = 'ltr'
  box.append(code)
  frame.replaceChildren(box, inviteChip(link, t('Your contact link')))
  const label = fitLabel([t('Copy link'), t('Copied'), t("Couldn't copy")])
  const copy = button('', 'btn trust-qr__copy')
  copy.setAttribute('aria-live', 'polite')
  copy.append(label.element)
  let timer = null
  copy.addEventListener(
    'click',
    safely(async () => {
      let ok = true
      try {
        await navigator.clipboard.writeText(link)
      } catch (err) {
        report(err)
        ok = false
      }
      clearTimeout(timer)
      label.show(ok ? t('Copied') : t("Couldn't copy"))
      timer = setTimeout(() => label.show(t('Copy link')), 1600)
    })
  )
  const reset = button(t('Reset link'), 'btn btn--quiet')
  reset.addEventListener(
    'click',
    safely(() => confirmReset(dialog, frame))
  )
  dialog.actions.replaceChildren(reset, copy)
  if (!dialog.dialog.contains(document.activeElement)) copy.focus()
}

function confirmReset(dialog, frame) {
  const sure = modal(
    t('Reset your contact link?'),
    [
      t(
        'Your old link and QR code stop working. People who saved them reach you only in rooms you share until they get the new link.'
      )
    ],
    'trust-modal--confirm',
    t('Cancel')
  )
  const go = button(t('Reset link'), 'btn btn--danger')
  go.addEventListener(
    'click',
    safely(() => {
      sure.close()
      showCard(dialog, frame, 'reset-contact-link')
    })
  )
  sure.actions.append(go)
  sure.open()
}
