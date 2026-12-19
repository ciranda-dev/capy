// Find a time: the schedule dialog's Propose times sends 2 to 8 times in the meeting's own zone
// ('propose-times'); the room shows a card drawn from the proposal's own record ('proposals'),
// where each time is marked Yes, If needed or No (your answers go once every time still to come is
// marked: the worker takes one answer per time); only the organizer picks ('pick-time'), after a
// confirm; the organizer, the owner or an admin calls it off. Upcoming lists the proposals waiting
// for a time, and the meeting a pick made says it. The whole renderer, booted on the fake DOM
// (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const CY = 'c'.repeat(64)
const ROOM = 'e'.repeat(64)
const PID = '100000000000001-0a0b0c0d'

const pad = (n) => String(n).padStart(2, '0')
const dayAfter = (days) => {
  const at = new Date(Date.now() + days * 24 * 3600 * 1000)
  return at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate())
}
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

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
  app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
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

const proposal = (over = {}) => ({
  id: PID,
  organizer: BO,
  at: Date.now() - 60000,
  title: 'Design review',
  description: '',
  tz: ZONE,
  minutes: 30,
  repeat: { freq: 'none', days: [], until: null },
  agenda: [{ id: 'x1', title: 'Mockups', minutes: 10, owner: null, notes: '' }],
  template: 'meeting',
  slots: [
    { date: dayAfter(2), time: '14:00' },
    { date: dayAfter(3), time: '10:00' }
  ],
  answers: {
    counts: [
      [0, 0, 1],
      [1, 0, 0]
    ],
    voters: [
      [[], [], [CY]],
      [[CY], [], []]
    ],
    voted: 1,
    missing: 2,
    everyone: false,
    mine: null,
    closed: null,
    ...(over.answers || {})
  },
  picked: null,
  mayPick: false,
  mayCancel: true,
  ...over,
  ...(over.answers ? { answers: { ...over.answers } } : {})
})

const line = {
  id: Date.now() - 50000 + '-00000001',
  at: Date.now() - 50000,
  from: BO,
  mine: false,
  verified: true,
  sealed: true,
  text: 'Proposed times for “Design review”',
  proposal: { id: PID }
}

test('the card: answers, the pick, the call-off', { skip: isBare }, async (t) => {
  const { app, sentOf } = await booted(t)
  app.frame({ type: 'messages', roomId: ROOM, messages: [line] })
  await app.settle(40)
  const card = () => document.querySelector('.meeting-card--proposal')
  t.ok(card(), 'a card, not a bubble')
  t.ok(card().textContent.includes('This proposal isn’t here yet.'), 'until its record is here')
  t.ok(
    sentOf('get-proposals').some((m) => m.roomId === ROOM),
    'the room’s proposals asked for'
  )

  app.frame({ type: 'proposals', roomId: ROOM, proposals: [proposal()] })
  await app.settle(20)
  t.ok(card().querySelector('.meeting-card__by').textContent.includes('Bo proposed times'))
  t.is(card().querySelectorAll('.proposal__slot').length, 2)
  t.alike(
    [...card().querySelectorAll('.proposal__tally')].map((tally) => tally.textContent),
    ['1 yes', '1 no']
  )
  t.ok(
    card().querySelector('.proposal__lede').textContent.includes('Bo picks the time'),
    'who picks, and that your answers help them'
  )
  t.is(
    card().querySelector('.proposal__foot').textContent,
    '1 of 3 answered, as far as this device knows'
  )
  t.absent(card().querySelector('.proposal__pick'), 'only the organizer picks')
  const level = (slot, value) =>
    card().querySelector(`.proposal__level[data-slot="${slot}"][data-level="${value}"]`)
  t.is(level(0, 2).textContent, 'Yes')
  t.is(
    level(0, 2).parentElement.getAttribute('aria-label').endsWith(': does it work for you?'),
    true
  )

  // One time marked: nothing goes yet; the second: both answers go, in one record
  level(0, 2).click()
  await app.settle(10)
  t.is(sentOf('answer-times').length, 0, 'every time takes an answer: it waits')
  t.is(level(0, 2).getAttribute('aria-checked'), 'true', 'your mark shows')
  t.ok(card().querySelector('.proposal__draft'), 'and says when it goes')
  level(1, 1).click()
  await app.settle(10)
  t.alike(sentOf('answer-times').at(-1), {
    type: 'answer-times',
    roomId: ROOM,
    proposalId: PID,
    answers: ['yes', 'if-needed']
  })

  // Sent: a change goes at once, and your answers can be taken back
  app.frame({
    type: 'proposals',
    roomId: ROOM,
    proposals: [proposal({ answers: { ...proposal().answers, mine: [2, 1], voted: 2 } })]
  })
  await app.settle(20)
  level(1, 0).click()
  await app.settle(10)
  t.alike(sentOf('answer-times').at(-1).answers, ['yes', 'no'])
  card().querySelector('.proposal__back').click()
  await app.settle(10)
  t.alike(sentOf('answer-times').at(-1).answers, [], 'Take back my answers')

  // The owner calls it off, after a confirm whose focus is on Keep it
  card().querySelector('.proposal__cancel').click()
  await app.settle(20)
  const dialog = [...document.querySelectorAll('.modal-dialog')].at(-1)
  t.is(dialog.querySelector('.modal__title').textContent, 'Cancel this proposal?')
  ;[...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel proposal').click()
  await app.settle(10)
  t.alike(sentOf('cancel-proposal').at(-1), {
    type: 'cancel-proposal',
    roomId: ROOM,
    proposalId: PID
  })

  // The organizer picks: the best first, a confirm, then the worker's word
  app.frame({
    type: 'proposals',
    roomId: ROOM,
    proposals: [proposal({ organizer: ME, mayPick: true })]
  })
  await app.settle(20)
  t.ok(card().querySelector('.proposal__lede').textContent.includes('You pick the time'))
  card().querySelector('.proposal__pick').click()
  await app.settle(10)
  const rows = [...document.querySelectorAll('.menu .menu__item')]
  t.is(rows.length, 2)
  t.ok(rows[0].textContent.includes('1 yes'), 'the most Yes first')
  rows[0].click()
  await app.settle(20)
  const confirm = [...document.querySelectorAll('.modal-dialog')].at(-1)
  t.ok(confirm.querySelector('.modal__title').textContent.startsWith('Pick '))
  ;[...confirm.querySelectorAll('button')].find((b) => b.textContent === 'Schedule it').click()
  await app.settle(10)
  const pick = sentOf('pick-time').at(-1)
  t.is(pick.proposalId, PID)
  t.is(pick.slot, 0)
  app.frame({ type: 'time-picked', roomId: ROOM, ref: pick.ref, proposalId: PID, meetingId: PID })
  await app.settle(10)
  t.absent(document.querySelector('.modal-dialog'), 'picked: the confirm closes')

  // Picked: the card says what was picked, and takes no answer
  app.frame({
    type: 'proposals',
    roomId: ROOM,
    proposals: [
      proposal({
        organizer: ME,
        picked: 0,
        answers: {
          ...proposal().answers,
          closed: { by: ME, at: Date.now(), counted: 1, yours: null }
        }
      })
    ]
  })
  await app.settle(20)
  t.ok(card().querySelector('.meeting-card__by').textContent.includes('You picked a time'))
  t.ok(card().querySelector('.proposal__lede').textContent.startsWith('Scheduled for '))
  t.ok(card().querySelector('.proposal__slot').classList.contains('is-picked'))
  t.ok(level(1, 2).hasAttribute('disabled'), 'nothing to answer once picked')
  t.absent(card().querySelector('.proposal__pick'))

  // Called off: the card dims and says who
  app.frame({
    type: 'proposals',
    roomId: ROOM,
    proposals: [
      proposal({
        answers: {
          ...proposal().answers,
          closed: { by: ME, at: Date.now(), counted: 1, yours: null }
        }
      })
    ]
  })
  await app.settle(20)
  t.ok(card().classList.contains('meeting-card--cancelled'))
  t.ok(card().querySelector('.meeting-card__by').textContent.includes('You cancelled the proposal'))

  // Upcoming: the open ones, under Waiting for a time
  const { waitingSection } = await app.load('js/views/schedule/proposal.js')
  t.is(waitingSection(), null, 'none open: no section')
  app.frame({ type: 'proposals', roomId: ROOM, proposals: [proposal()] })
  await app.settle(10)
  const section = waitingSection()
  t.is(section.querySelector('.upcoming__group-title').firstChild.textContent, 'Waiting for a time')
  t.ok(section.querySelector('.upcoming-row__meta').textContent.includes('2 times · 1 answered'))
  t.is(section.querySelector('.upcoming-row__actions button').textContent, 'Answer')
  t.alike(app.uncaught, [])
})

test('the schedule dialog proposes times', { skip: isBare }, async (t) => {
  const { app, sentOf } = await booted(t)
  const { openEditor } = await app.load('js/views/schedule/editor.js')
  openEditor({ roomId: ROOM })
  await app.settle(20)
  const dialog = document.querySelector('.modal-dialog.sched-dialog')
  const mode = dialog.querySelector('.sched-mode')
  t.ok(mode, 'One time · Propose times, for a new meeting')
  t.is(mode.getAttribute('role'), 'radiogroup')
  ;[...mode.querySelectorAll('.seg__item')][1].click()
  await app.settle(10)
  t.ok(dialog.querySelector('.sched-when').hidden, 'the one time goes')
  t.absent(dialog.querySelector('.sched-propose').hidden, 'the times to propose come')
  t.ok(dialog.querySelector('.sched-repeat').hidden, 'a proposal doesn’t repeat')
  const slots = () => [...dialog.querySelectorAll('.sched-slot')]
  t.is(slots().length, 2)
  const submit = dialog.querySelector('button[type=submit]')
  t.is(submit.textContent, 'Propose times')
  t.ok(submit.disabled, 'no title yet')
  const type = (input, value) => {
    input.value = value
    input.dispatchEvent(new window.Event('input'))
  }
  type(dialog.querySelector('#sched-title'), 'Design review')
  await app.settle(5)
  const date = (i) => slots()[i].querySelector('input[type=date]')
  const time = (i) => slots()[i].querySelector('input[type=time]')
  type(date(0), dayAfter(2))
  type(time(0), '14:00')
  type(date(1), dayAfter(2))
  type(time(1), '14:00')
  await app.settle(5)
  t.is(slots()[1].querySelector('.sched-slot__error').textContent, 'Two times are the same')
  t.ok(submit.disabled, 'two the same hold it')
  type(date(1), dayAfter(-1))
  await app.settle(5)
  t.is(slots()[1].querySelector('.sched-slot__error').textContent, 'This time has passed')
  type(date(1), dayAfter(3))
  await app.settle(5)
  t.absent(submit.disabled, 'two good times: it may go')
  dialog.querySelector('.sched-slots__add').click()
  await app.settle(5)
  t.is(slots().length, 3)
  t.is(date(2).value, dayAfter(4), 'a new time starts a day after the one before')
  t.ok(slots()[2].querySelector('.sched-slot__remove'), 'the third can go')
  t.absent(slots()[1].querySelector('.sched-slot__remove'), 'the first two can’t')
  dialog.querySelector('form').dispatchEvent(new window.Event('submit'))
  await app.settle(10)
  const sent = sentOf('propose-times').at(-1)
  t.is(sent.roomId, ROOM)
  t.is(sent.proposal.title, 'Design review')
  t.alike(sent.proposal.slots, [
    { date: dayAfter(2), time: '14:00' },
    { date: dayAfter(3), time: '14:00' },
    { date: dayAfter(4), time: '14:00' }
  ])
  t.is(sent.proposal.date, undefined, 'times, not a date')
  t.alike(sent.proposal.repeat, { freq: 'none', days: [], until: null })
  t.is(submit.textContent, 'Proposing…')
  app.frame({ type: 'times-proposed', roomId: ROOM, ref: sent.ref, proposalId: PID })
  await app.settle(10)
  t.absent(document.querySelector('.modal-dialog.sched-dialog'), 'proposed: it closes')

  // Back to One time keeps the first time in the ordinary fields
  openEditor({ roomId: ROOM })
  await app.settle(20)
  const again = document.querySelector('.modal-dialog.sched-dialog')
  const seg = () => [...again.querySelectorAll('.sched-mode .seg__item')]
  seg()[1].click()
  await app.settle(5)
  type(again.querySelector('.sched-slot input[type=date]'), dayAfter(5))
  seg()[0].click()
  await app.settle(5)
  t.is(again.querySelector('.sched-when input[type=date]').value, dayAfter(5))
  t.is(again.querySelector('button[type=submit]').textContent, 'Schedule')

  // Editing a meeting has no Propose times
  openEditor({
    roomId: ROOM,
    meeting: {
      id: PID,
      title: 'X',
      date: dayAfter(2),
      time: '10:00',
      tz: ZONE,
      minutes: 30,
      repeat: { freq: 'none', days: [], until: null },
      agenda: []
    }
  })
  await app.settle(20)
  t.absent(document.querySelector('.modal-dialog.sched-dialog .sched-mode'))
  t.alike(app.uncaught, [])
})
