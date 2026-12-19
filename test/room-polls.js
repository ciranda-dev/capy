// Polls in the room: Attach → Poll opens the dialog, which says that votes are open and named
// before anything is sent and holds the question and options to the worker's limits; the poll is
// drawn in its author's bubble from the state the worker sends ('room-polls'); a click votes
// ('vote-room-poll'), your own answer again takes it back; the author, the owner or an admin closes
// it ('close-room-poll'), and the author's window writes the close itself the first time it is open
// after the poll's close time. The room list, the More menu and the delete confirm say what a poll
// is. Never in a secure room. The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const CY = 'c'.repeat(64)
const ROOM = 'e'.repeat(64)
const SECURE = 'f'.repeat(64)

async function booted(t) {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const sentOf = (type) =>
    app.ipc.sent
      .map(({ data }) => {
        try {
          return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
        } catch {
          return null
        }
      })
      .filter((message) => message?.type === type)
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
      { id: SECURE, name: 'Secret', invite: 'x', info: {}, secure: { capacity: 2, eraseAt: 0 } }
    ]
  })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, role: 'owner' },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2 },
      { key: CY, name: 'Cy', tag: 'cccc', look: 3 }
    ]
  })
  return { app, sentOf }
}

const now = Date.now()
const poll = (over = {}) => ({
  question: 'What do we ship first?',
  options: ['The onboarding', 'Search & ask', 'Both'],
  multiple: false,
  closesAt: 0,
  ...over
})
const theirs = {
  id: now - 5000 + '-00000001',
  at: now - 5000,
  from: BO,
  mine: false,
  verified: true,
  sealed: true,
  text: '📊 What do we ship first?\n1. The onboarding\n2. Search & ask\n3. Both\n(A poll: vote in Capy 1.0.21 or later)',
  poll: poll()
}
const state = (over = {}) => ({
  counts: [2, 0, 1],
  voters: [[BO, CY], [], [ME]],
  voted: 3,
  missing: 1,
  everyone: false,
  mine: [2],
  closed: null,
  mayClose: false,
  ...over
})

test('a poll in the room: its card, a vote, its close', { skip: isBare }, async (t) => {
  const { app, sentOf } = await booted(t)
  app.frame({ type: 'messages', roomId: ROOM, messages: [theirs] })
  await app.settle(40)
  t.ok(
    sentOf('get-room-polls').some((m) => m.roomId === ROOM),
    'the room’s polls are asked for'
  )
  t.absent(
    sentOf('get-room-polls').some((m) => m.roomId === SECURE),
    'never a secure room’s'
  )
  const card = () => document.querySelector('.bubble--poll .poll-msg')
  t.ok(card(), 'the poll is a card in its bubble')
  t.is(card().getAttribute('aria-label'), 'Poll: What do we ship first?')
  t.is(card().querySelector('.poll-msg__eyebrow').textContent, 'POLL', 'before its state: POLL')
  t.is(card().querySelectorAll('.poll-msg__opt').length, 3)
  t.is(
    card().querySelector('.poll-msg__opt').getAttribute('aria-disabled'),
    'true',
    'nothing to vote on until its state came'
  )

  app.frame({ type: 'room-polls', roomId: ROOM, polls: { [theirs.id]: state() } })
  await app.settle(20)
  t.is(card().querySelector('.poll-msg__eyebrow').textContent, 'POLL · 3 voted · open')
  t.is(card().querySelector('.poll-msg__eyebrow').title, 'Votes that reached this device')
  const options = () => [...card().querySelectorAll('.poll-msg__opt')]
  t.alike(
    options().map((row) => row.getAttribute('aria-pressed')),
    ['false', 'false', 'true'],
    'your vote is pressed'
  )
  t.is(options()[0].getAttribute('aria-label'), 'The onboarding: 2 (67%)')
  t.is(options()[2].getAttribute('aria-label'), 'Both: 1 (33%), your answer')
  t.is(options()[0].querySelector('.poll-msg__count').textContent, '2')
  t.ok(
    card().querySelector('.poll-msg__who').getAttribute('aria-label'),
    'Who voted for The onboarding: 2'
  )
  t.ok(
    card()
      .querySelector('.poll-msg__reach')
      .textContent.includes('1 hasn’t voted yet, as far as this device knows'),
    'who hasn’t voted, as far as this device knows'
  )
  t.ok(
    card().querySelector('.poll-msg__foot').textContent.includes('Open until it’s closed'),
    'no close time'
  )
  t.absent(card().querySelector('.poll-msg__close'), 'no Close poll for whoever may not')

  // A vote: one answer moves it; your own again takes it back
  options()[0].click()
  await app.settle(10)
  t.alike(sentOf('vote-room-poll').at(-1), {
    type: 'vote-room-poll',
    roomId: ROOM,
    messageId: theirs.id,
    choices: [0]
  })
  t.is(card().getAttribute('aria-busy'), 'true', 'the card waits for the room’s word')
  t.is(options()[1].getAttribute('aria-disabled'), 'true')
  app.frame({
    type: 'room-polls',
    roomId: ROOM,
    polls: { [theirs.id]: state({ counts: [3, 0, 0], voters: [[BO, CY, ME], [], []], mine: [0] }) }
  })
  await app.settle(20)
  t.is(card().getAttribute('aria-busy'), null, 'it landed')
  options()[0].click()
  await app.settle(10)
  t.alike(sentOf('vote-room-poll').at(-1).choices, [], 'your answer again takes it back')
  t.is(sentOf('vote-room-poll').length, 2)

  // The voters, named
  app.frame({ type: 'room-polls', roomId: ROOM, polls: { [theirs.id]: state() } })
  await app.settle(20)
  card().querySelector('.poll-msg__who').click()
  await app.settle(10)
  const voters = document.querySelector('.menu.voters')
  t.ok(voters, 'who voted for it')
  t.alike(
    [...voters.querySelectorAll('.voters__name')].map((name) => name.textContent),
    ['Bo', 'Cy']
  )
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
  await app.settle(5)
  t.absent(document.querySelector('.menu.voters'), 'Esc closes it')

  // The room list says it is a poll, by its question
  t.ok(
    [...document.querySelectorAll('.room-row__preview')].some((row) =>
      row.textContent.includes('Poll · What do we ship first?')
    ),
    'the room list: Poll · its question'
  )

  // The room's owner may close it: the card's button and the More menu, after a confirm
  app.frame({
    type: 'room-polls',
    roomId: ROOM,
    polls: { [theirs.id]: state({ mayClose: true }) }
  })
  await app.settle(20)
  const menu = await app.load('js/views/chat/messagemenu.js')
  const labels = menu.menuItems(theirs).map((item) => item.label)
  t.ok(labels.includes('Close poll'), 'More has Close poll')
  t.ok(labels.includes('Copy text'))
  t.absent(labels.includes('Copy code'))
  card().querySelector('.poll-msg__close').click()
  await app.settle(20)
  const dialog = [...document.querySelectorAll('.modal-dialog')].at(-1)
  t.is(dialog.querySelector('.modal__title').textContent, 'Close this poll?')
  ;[...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Close poll').click()
  await app.settle(10)
  t.alike(sentOf('close-room-poll').at(-1), {
    type: 'close-room-poll',
    roomId: ROOM,
    messageId: theirs.id
  })

  // Closed: no vote, who closed it, what it counted, and that your vote wasn't in it
  app.frame({
    type: 'room-polls',
    roomId: ROOM,
    polls: {
      [theirs.id]: state({
        missing: 0,
        closed: { by: BO, at: now, counted: 2, yours: false }
      })
    }
  })
  await app.settle(20)
  t.is(card().querySelector('.poll-msg__eyebrow').textContent, 'POLL · 3 voted · closed')
  t.ok(card().querySelector('.poll-msg__foot').textContent.includes('Closed by Bo'))
  t.ok(card().querySelector('.poll-msg__reach').textContent.includes('2 votes counted'))
  t.ok(
    card()
      .querySelector('.poll-msg__reach')
      .textContent.includes('Your vote wasn’t counted in the close')
  )
  t.ok(options()[0].classList.contains('is-top'), 'the most votes stand out')
  const before = sentOf('vote-room-poll').length
  options()[1].click()
  await app.settle(10)
  t.is(sentOf('vote-room-poll').length, before, 'a closed poll takes no vote')
  t.absent(card().querySelector('.poll-msg__close'))

  // Deleting it says what stays
  menu
    .menuItems(theirs)
    .find((item) => item.label === 'Delete for everyone')
    .run()
  await app.settle(20)
  t.ok(
    [...document.querySelectorAll('.modal-dialog .modal__note')].some((note) =>
      note.textContent.includes(
        'Who voted and which option numbers they chose stay in the room’s history.'
      )
    ),
    'the delete confirm says what stays'
  )
  t.alike(app.uncaught, [])
})

test('the author’s window closes its poll once its time came', { skip: isBare }, async (t) => {
  const { app, sentOf } = await booted(t)
  const mine = {
    id: now - 4000 + '-00000002',
    at: now - 4000,
    from: ME,
    mine: true,
    verified: true,
    sealed: true,
    text: '📊 Lunch?',
    poll: poll({ question: 'Lunch?', options: ['Yes', 'No'], closesAt: now - 1000 })
  }
  const later = {
    ...mine,
    id: now - 3000 + '-00000003',
    poll: poll({ question: 'Later?', options: ['Yes', 'No'], closesAt: now + 3600000 })
  }
  app.frame({ type: 'messages', roomId: ROOM, messages: [mine, later, theirs] })
  await app.settle(30)
  const open = state({ counts: [0, 0], voters: [[], []], voted: 0, mine: null, mayClose: true })
  app.frame({
    type: 'room-polls',
    roomId: ROOM,
    polls: {
      [mine.id]: open,
      [later.id]: open,
      [theirs.id]: { ...open, counts: [0, 0, 0], voters: [[], [], []] }
    }
  })
  await app.settle(30)
  t.alike(
    sentOf('close-room-poll').map((m) => m.messageId),
    [mine.id],
    'only your poll whose time came closes, by itself'
  )
  // the push that follows doesn't make it write the close twice
  app.frame({ type: 'room-polls', roomId: ROOM, polls: { [mine.id]: open } })
  await app.settle(30)
  t.is(sentOf('close-room-poll').length, 1, 'once')
  const foot = (question) =>
    document
      .querySelector(`.poll-msg[aria-label="Poll: ${question}"] .poll-msg__foot`)
      .textContent.replace(/\s+/g, ' ')
  t.ok(foot('Lunch?').includes('Past its close time'), 'its time came')
  t.ok(foot('Later?').includes('when your Capy is next open'), 'a close time is your Capy’s')
})

test('the New poll dialog', { skip: isBare }, async (t) => {
  const { app, sentOf } = await booted(t)
  app.frame({ type: 'messages', roomId: ROOM, messages: [theirs] })
  await app.settle(30)
  const attach = document.querySelector('form.composer .composer__icon[aria-label="Attach"]')
  attach.click()
  await app.settle(10)
  const rows = () => [...document.querySelectorAll('.menu .menu__item')].map((b) => b.textContent)
  t.alike(rows().slice(0, 3), ['Photos and videos', 'File', 'Poll'], 'Poll after File')
  t.ok(rows()[3].startsWith('Code block'), 'then the line, and Code block')
  ;[...document.querySelectorAll('.menu .menu__item')].find((b) => b.textContent === 'Poll').click()
  await app.settle(20)
  const dialog = document.querySelector('.modal-dialog.poll-dialog')
  t.ok(dialog, 'Poll opens the dialog')
  t.is(
    dialog.querySelector('.modal__sub').textContent,
    'Everyone in the room, now and later, will see who voted for what.',
    'it says votes are named before anything is sent'
  )
  t.ok(
    dialog.textContent.includes(
      'People on a Capy before 1.0.21 or a phone before 0.0.11 see the question and its options as a plain message and can’t vote.'
    )
  )
  const send = dialog.querySelector('.poll-form__send')
  t.is(send.getAttribute('aria-disabled'), 'true', 'nothing to send yet')
  const type = (input, value) => {
    input.value = value
    input.dispatchEvent(new window.Event('input'))
  }
  const question = dialog.querySelector('.poll-form__q')
  type(question, '  Lunch where?  ')
  const inputs = () => [...dialog.querySelectorAll('.poll-form__opt-input')]
  t.is(inputs().length, 2, 'two options to start')
  t.is(dialog.querySelectorAll('.poll-form__remove').length, 0, 'the first two can’t be removed')
  type(inputs()[0], 'Pizza')
  type(inputs()[1], ' pizza ')
  await app.settle(5)
  t.is(dialog.querySelector('.poll-form__same').textContent, 'Two options say the same thing')
  t.is(inputs()[1].getAttribute('aria-invalid'), 'true')
  t.is(send.getAttribute('aria-disabled'), 'true')
  type(inputs()[1], 'Sushi')
  await app.settle(5)
  t.is(send.getAttribute('aria-disabled'), null, 'a question and two options: it may go')
  dialog.querySelector('.poll-form__add').click()
  await app.settle(5)
  t.is(inputs().length, 3)
  t.is(dialog.querySelectorAll('.poll-form__remove').length, 1, 'the third one can go')
  t.is(dialog.querySelector('.poll-form__count').textContent, '3 of 10')
  // over the limit: held, never cut
  type(inputs()[2], 'x'.repeat(101))
  await app.settle(5)
  t.is(send.getAttribute('aria-disabled'), 'true', 'an option past 100 holds it')
  t.is(inputs()[2].value.length, 101)
  type(inputs()[2], '')
  // Several answers, closing in a day
  ;[...dialog.querySelectorAll('.poll-form__pick .seg__item')][1].click()
  const closes = dialog.querySelector('.poll-form__closes')
  closes.value = '24h'
  closes.dispatchEvent(new window.Event('change'))
  await app.settle(5)
  t.is(
    dialog.querySelector('.poll-form__hint').textContent,
    'Closes when your Capy is next open after that time'
  )
  dialog.querySelector('form').dispatchEvent(new window.Event('submit'))
  await app.settle(10)
  const sent = sentOf('add-room-poll').at(-1)
  t.is(sent.roomId, ROOM)
  t.is(sent.poll.question, 'Lunch where?', 'trimmed')
  t.alike(sent.poll.options, ['Pizza', 'Sushi'], 'the empty row left out')
  t.is(sent.poll.multiple, true)
  t.ok(Math.abs(sent.poll.closesAt - (Date.now() + 24 * 3600000)) < 60000, 'a day from now')
  t.is(send.textContent, 'Sending…')
  // a refusal says why, and it may go again
  app.frame({
    type: 'error',
    request: 'add-room-poll',
    roomId: ROOM,
    message: 'A poll has 2 to 10 options'
  })
  await app.settle(10)
  t.is(
    dialog.querySelector('.modal__error').textContent,
    'Couldn’t send the poll: A poll has 2 to 10 options'
  )
  dialog.querySelector('form').dispatchEvent(new window.Event('submit'))
  await app.settle(10)
  app.frame({
    type: 'room-poll-added',
    roomId: ROOM,
    ref: sentOf('add-room-poll').at(-1).ref,
    messageId: now + '-00000009'
  })
  await app.settle(10)
  t.absent(document.querySelector('.modal-dialog.poll-dialog'), 'the room took it: it closes')

  // A secure room's Attach is hidden; and a muted person's menu has no Poll
  const chat = await app.load('js/views/chat/state.js')
  chat.rooms.get(ROOM).chatMuted = true
  attach.click()
  await app.settle(10)
  t.absent(rows().includes('Poll'), 'no poll while muted')
  t.alike(app.uncaught, [])
})
