const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const MEI = 'c'.repeat(64)
const LU = 'd'.repeat(64)
const NOOR = '1'.repeat(64)
const GONE = '2'.repeat(64)
const ROOM = 'e'.repeat(64)
const DM = 'f'.repeat(64)
const SAM = '3'.repeat(64)
const KAI = '4'.repeat(64)
const FIRST = 'Hi, it’s Lucas from the offsite.\nCan we talk?'

test('should list people, answer requests and keep a contact', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const sent = (type) =>
    app.ipc.sent
      .map(({ data }) => {
        try {
          return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
        } catch {
          return null
        }
      })
      .filter((message) => message?.type === type)
  const last = (type) => {
    const { type: _, ...rest } = sent(type).at(-1) || {}
    return rest
  }
  const press = (node) => {
    t.ok(node, 'there to press')
    node.click()
  }
  const submit = (form) => form.dispatchEvent(new window.Event('submit', { cancelable: true }))
  const type = (input, text) => {
    input.value = text
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  }

  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({
    type: 'rooms',
    rooms: [
      { id: ROOM, name: 'Room', invite: 'invite', info: {} },
      {
        id: DM,
        name: 'Ana, Mei Tanaka',
        invite: null,
        info: { direct: true },
        direct: { key: MEI, name: 'Mei Tanaka', waiting: true }
      }
    ]
  })
  const person = (key, name, fields = {}) => ({
    key,
    tag: key.slice(0, 4),
    name,
    look: 0,
    safety: '',
    verified: false,
    blocked: false,
    saved: false,
    state: null,
    nickname: '',
    note: '',
    rooms: [],
    orgs: [],
    online: false,
    presence: null,
    direct: null,
    adding: [],
    ...fields
  })
  app.frame({
    type: 'contacts',
    contacts: [
      person(MEI, 'Mei Tanaka', {
        saved: true,
        state: 'mutual',
        nickname: 'Mei',
        note: 'Lead',
        direct: DM
      }),
      person(NOOR, 'Noor', { rooms: [{ id: ROOM, name: 'Room' }] }),
      person(SAM, 'Sam', { saved: true, state: 'sent' }),
      person(GONE, 'Gone', { saved: true, blocked: true })
    ]
  })
  const DM_OFFER = {
    id: 'o1',
    kind: 'dm',
    at: 1,
    from: { key: LU, name: 'Lucas' },
    text: FIRST
  }
  const ROOM_OFFER = {
    id: 'o2',
    kind: 'room',
    at: 2,
    from: { key: LU, name: 'Lucas' },
    invite: { invite: 'y', secure: false, name: 'Offsite' }
  }
  const CONTACT_OFFER = { id: 'o3', kind: 'contact', at: 3, from: { key: KAI, name: 'Kai' } }
  const STRANGE = { id: 'o4', kind: 'org', at: 4, from: { key: KAI, name: 'Kai' } }
  app.frame({ type: 'contact-offers', offers: [DM_OFFER, ROOM_OFFER, CONTACT_OFFER, STRANGE] })
  await app.settle(20)

  t.is(document.querySelector('.side__people').getAttribute('aria-label'), 'People, 3 requests')
  const state = await app.load('js/views/chat/state.js')
  t.is(state.roomFace(state.rooms.get(DM)).name, 'Mei', 'a direct room goes by the nickname')
  t.is(state.roomFace(state.rooms.get(ROOM)).name, 'Room')

  const events = await app.load('js/events.js')
  events.emit('open-room', { roomId: DM })
  await app.settle(50)
  const composer = () => document.querySelector('.composer__input')
  t.ok(composer().disabled, 'a message request waits for the reply')
  t.is(composer().placeholder, 'Wait for them to reply')
  app.frame({
    type: 'rooms',
    rooms: [
      { id: ROOM, name: 'Room', invite: 'invite', info: {} },
      {
        id: DM,
        name: 'Ana, Mei Tanaka',
        invite: null,
        info: { direct: true },
        direct: { key: MEI, name: 'Mei Tanaka', waiting: false }
      }
    ]
  })
  await app.settle(50)
  t.absent(composer().disabled, 'they replied: write on')

  events.emit('open-people', {})
  await app.settle(20)
  const pane = document.getElementById('pane-people')
  const $ = (selector) => pane.querySelector(selector)
  const button = (focus) => pane.querySelector(`[data-focus="${focus}"]`)
  t.alike(
    [...pane.querySelectorAll('.people__group-title')].map((title) => title.firstChild.textContent),
    ['Requests', 'Contacts', 'Sent', 'People in your rooms', 'Blocked']
  )
  t.is($('.person-row__real').textContent, 'Mei Tanaka', 'the real name under the nickname')
  t.ok($('.people__offer .invite-card'), 'a room offer is the invite card')
  t.ok($('.people__offer').textContent.includes('Lucas invited you'))
  t.is($('.person-row__message').textContent, FIRST, 'a message request shows its first message')
  t.alike(
    [...$('.person-row--request').querySelectorAll('.person-row__actions button')].map(
      (one) => one.textContent
    ),
    ['Block', 'Ignore', 'Add contact', 'Reply']
  )
  t.ok(pane.textContent.includes('Wants to add you as a contact'))

  press(button('o1:add'))
  t.alike(last('contact-save'), { link: LU }, 'Add contact sends a request, the offer stays')
  const blocks = sent('set-contact').length
  press(button('o1:block'))
  t.is(sent('set-contact').length, blocks, 'Block asks first')
  press(
    [...document.querySelectorAll('dialog.trust-modal--confirm')]
      .at(-1)
      .querySelector('.btn--danger')
  )
  t.alike(last('set-contact'), { key: LU, blocked: true })

  press(button('o3:no'))
  t.alike(last('contact-offer-answer'), { id: 'o3', accept: false }, 'Ignore declines, silently')
  t.ok(button('o3:yes').disabled, 'both wait for the answer')
  t.ok(button('o1:yes').disabled, 'one answer at a time')
  app.frame({ type: 'contact-offer-answered', id: 'o3', roomId: null })
  app.frame({ type: 'contact-offers', offers: [DM_OFFER, ROOM_OFFER] })
  app.frame({
    type: 'contacts',
    contacts: [
      person(MEI, 'Mei Tanaka', {
        saved: true,
        state: 'mutual',
        nickname: 'Mei',
        note: 'Lead',
        direct: DM
      }),
      person(NOOR, 'Noor', { rooms: [{ id: ROOM, name: 'Room' }] }),
      person(SAM, 'Sam', { saved: true, state: 'sent' }),
      person(LU, 'Lucas', { saved: true, state: 'sent' }),
      person(GONE, 'Gone', { saved: true, blocked: true })
    ]
  })
  await app.settle(20)
  t.absent(button('o3:no'), 'answered, gone')
  t.is(button('o1:add').textContent, 'Request sent')
  t.ok(button('o1:add').disabled)
  press(button('o1:yes'))
  t.alike(
    last('contact-offer-answer'),
    { id: 'o1', accept: true },
    'Reply accepts the conversation'
  )
  app.frame({ type: 'contact-offer-answered', id: 'o1', roomId: null })
  app.frame({ type: 'contact-offers', offers: [ROOM_OFFER] })
  await app.settle(20)
  press(button('o2:yes'))
  t.alike(last('contact-offer-answer'), { id: 'o2', accept: true }, 'Join accepts')
  t.is(button('o2:yes').textContent, 'Joining…')
  t.ok(button('o2:no').disabled)

  press(button(SAM + ':cancel'))
  t.alike(last('set-contact'), { key: SAM, saved: false }, 'Cancel request')
  press(button(NOOR + ':add'))
  t.alike(last('contact-save'), { link: NOOR })
  press(button(GONE + ':unblock'))
  t.alike(last('set-contact'), { key: GONE, blocked: false })
  press(button(MEI + ':message'))
  t.is(sent('contact-direct').length, 0, 'their direct room is open already: no new one')
  t.is(state.chat.current?.id, DM)
  events.emit('open-people', {})
  await app.settle(20)
  const directs = sent('contact-direct').length
  press(button(NOOR + ':message'))
  t.is(sent('contact-direct').length, directs, 'anyone else: a first message first')
  const request = [...document.querySelectorAll('.modal__form')].at(-1)
  const words = request.querySelector('textarea')
  const go = request.querySelector('button[type="submit"]')
  t.ok(go.disabled, 'nothing to send yet')
  type(words, '   ')
  t.ok(go.disabled)
  type(words, ' Hello Noor ')
  t.absent(go.disabled)
  submit(request)
  t.alike(last('contact-direct'), { key: NOOR, text: 'Hello Noor' })
  t.ok(words.disabled, 'it waits for the worker')
  app.frame({
    type: 'error',
    request: 'contact-direct',
    key: NOOR,
    message: 'Wait for them to reply'
  })
  await app.settle(20)
  t.is(
    request.querySelector('.modal__error').textContent,
    'Wait for them to reply',
    'refused: said there'
  )
  t.is(words.value, ' Hello Noor ', 'and the words are kept')
  t.absent(go.disabled)
  submit(request)
  app.frame({ type: 'contact-room', roomId: ROOM, key: NOOR })
  await app.settle(20)
  t.absent(request.isConnected, 'sent: the dialog closes')

  const detail = () => document.querySelector('.person-detail')
  press(button(MEI + ':open'))
  const nickname = detail().querySelector('#contact-nickname')
  const save = detail().querySelector('button[type="submit"]')
  t.is(nickname.value, 'Mei')
  t.is(detail().querySelector('#contact-note').value, 'Lead')
  t.ok(save.disabled, 'nothing to save yet')
  type(nickname, '  Mimi ')
  t.absent(save.disabled)
  submit(detail())
  t.alike(last('set-contact'), { key: MEI, nickname: 'Mimi', note: 'Lead' }, 'trimmed')
  t.absent(detail(), 'saving closes it')

  press(button(MEI + ':open'))
  press(
    [...detail().querySelectorAll('button')].find((one) => one.textContent === 'Remove contact')
  )
  t.alike(
    last('set-contact'),
    { key: MEI, saved: false, nickname: '', note: '' },
    'and forgets the nickname and note'
  )

  press(button(MEI + ':open'))
  const before = sent('set-contact').length
  press([...detail().querySelectorAll('button')].find((one) => one.textContent === 'Block'))
  t.is(sent('set-contact').length, before, 'Block asks first')
  press(
    [...document.querySelectorAll('dialog.trust-modal--confirm')]
      .at(-1)
      .querySelector('.btn--danger')
  )
  t.alike(last('set-contact'), { key: MEI, blocked: true })

  press(pane.querySelector('.people__header .btn--primary'))
  const add = [...document.querySelectorAll('dialog.contact-add')].at(-1)
  const link = add.querySelector('input')
  const send = add.querySelector('button[type="submit"]')
  type(link, 'nope')
  t.ok(send.disabled, 'not a link or key')
  t.is(add.querySelector('.input-hint').textContent, 'That isn’t a contact link or key')
  const withSecret = 'CAPY://CONTACT/' + LU.toUpperCase() + '/' + 'Y'.repeat(52)
  type(link, '  ' + withSecret + ' ')
  t.absent(send.disabled)
  submit(add.querySelector('form'))
  t.alike(last('contact-save'), { link: withSecret }, 'the whole text, its secret with it')

  press(pane.querySelector('.people__header .btn--primary'))
  const mine = [...document.querySelectorAll('dialog.contact-add')].at(-1)
  t.alike(sent('get-contact-card').length > 0, true)
  app.frame({ type: 'contact-card', key: ME, link: 'capy://contact/old', size: 1, rows: ['1'] })
  await app.settle(20)
  const reset = () =>
    [...mine.querySelectorAll('button')].find((one) => one.textContent === 'Reset link')
  press(reset())
  t.is(sent('reset-contact-link').length, 0, 'Reset asks first')
  t.is(
    [...document.querySelectorAll('dialog.trust-modal--confirm')]
      .at(-1)
      .querySelector('.set-modal__sub').textContent,
    'Your old link and QR code stop working. People who saved them reach you only in rooms you share until they get the new link.'
  )
  press(
    [...document.querySelectorAll('dialog.trust-modal--confirm')]
      .at(-1)
      .querySelector('.btn--danger')
  )
  t.is(sent('reset-contact-link').length, 1)
  app.frame({ type: 'contact-card', key: ME, link: 'capy://contact/new', size: 1, rows: ['1'] })
  await app.settle(20)
  t.ok(reset(), 'the new link has its own Reset')
  t.is(mine.querySelectorAll('.trust-qr__copy').length, 1, 'and one Copy link')

  app.frame({ type: 'contact-offers', offers: [] })
  events.emit('open-people', {})
  await app.settle(20)
  t.is(document.querySelector('.side__people').getAttribute('aria-label'), 'People')
  t.absent($('.people__offer'))

  const LINK = 'capy://contact/' + 'y'.repeat(52) + '/' + 'n'.repeat(52)
  events.emit('open-room', { roomId: ROOM })
  app.frame({
    type: 'messages',
    roomId: ROOM,
    messages: [
      {
        id: '000000000000001-0a0b0c0d',
        from: LU,
        text: 'Noor: ' + LINK,
        at: Date.now(),
        mine: false,
        verified: true,
        contact: NOOR,
        contactLink: LINK
      }
    ]
  })
  await app.settle(50)
  const action = () => document.querySelector('.contact-card__action')
  t.is(action()?.textContent, 'Add contact')
  press(action())
  t.alike(last('contact-save'), { link: LINK }, 'the chat card saves the link, secret and all')
  t.is(action().textContent, 'Saving…')
  app.frame({
    type: 'contacts',
    contacts: [person(NOOR, 'Noor', { online: true, rooms: [{ id: ROOM, name: 'Room' }] })]
  })
  await app.settle(20)
  t.ok(action().disabled, 'a presence change does not bring the button back')
  app.frame({ type: 'error', request: 'contact-save', message: 'No' })
  await app.settle(20)
  t.is(action().textContent, 'Add contact', 'a refused save does')
  t.absent(action().disabled)
  app.frame({
    type: 'contacts',
    contacts: [
      person(NOOR, 'Noor', { saved: true, state: 'sent', rooms: [{ id: ROOM, name: 'Room' }] })
    ]
  })
  app.frame({ type: 'contact-saved', key: NOOR })
  await app.settle(20)
  t.is(action().textContent, 'Request sent')
  t.ok(action().disabled)
  app.frame({
    type: 'contacts',
    contacts: [
      person(NOOR, 'Noor', { saved: true, state: 'mutual', rooms: [{ id: ROOM, name: 'Room' }] })
    ]
  })
  await app.settle(20)
  t.is(action().textContent, 'Message', 'mutual: Message')

  app.frame({
    type: 'contacts',
    contacts: [person(KAI, 'Kai', { saved: true, state: 'mutual' })]
  })
  app.frame({ type: 'contact-saved', key: KAI, link: KAI })
  await app.settle(20)
  t.ok(
    [...document.querySelectorAll('.toast')].some((one) =>
      one.textContent.includes('Added to your contacts')
    ),
    'accepting by Add contact says so, in the worker’s order'
  )

  t.is(app.uncaught.length, 0, 'nothing thrown')
})
