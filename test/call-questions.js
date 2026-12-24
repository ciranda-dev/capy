const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const CALL = '100000000000002-0a0b0c0e'

async function booted(t) {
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
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2 }
    ]
  })
  return { app, sentOf }
}

const id = (n) => String(n).repeat(32)
const question = (n, over = {}) => ({
  id: id(n),
  seq: n,
  text: 'Question ' + n,
  momentMs: 1000 * n,
  anon: false,
  by: BO,
  mine: false,
  votes: 0,
  voted: false,
  answered: false,
  answeredMs: null,
  hidden: false,
  pinned: false,
  ...over
})
const LIST = [
  question(1, { pinned: true, votes: 1 }),
  question(2, { votes: 3, voted: true }),
  question(3, { anon: true, by: '', mine: true }),
  question(4, { by: ME, mine: true }),
  question(5, { answered: true, answeredMs: 65000, votes: 2 }),
  question(6, { hidden: true })
]
const reply = (over = {}) => ({
  type: 'questions',
  roomId: ROOM,
  callId: CALL,
  questions: LIST,
  moderates: false,
  anonymous: false,
  ...over
})

test(
  'the call’s Questions: the list, a vote, the marks and the composer',
  { skip: isBare },
  async (t) => {
    const { app, sentOf } = await booted(t)
    const { renderQuestions, unseenQuestions } = await app.load('js/views/call/questions.js')
    const content = document.createElement('div')
    document.body.append(content)
    const who = (key) => ({
      key,
      name: key === BO ? 'Bo' : 'Ana',
      tag: key.slice(0, 4),
      me: key === ME
    })
    const ctx = { roomId: ROOM, callId: CALL, who, people: () => [ME, BO] }
    renderQuestions(content, ctx)
    t.alike(sentOf('get-questions').at(-1), { type: 'get-questions', roomId: ROOM, callId: CALL })
    t.ok(content.querySelector('.questions__empty').hidden, 'nothing said before the list came')

    app.frame(reply({ questions: [] }))
    await app.settle(10)
    t.absent(content.querySelector('.questions__empty').hidden, 'an empty call says so')
    t.is(content.querySelector('.questions__empty').textContent, 'No questions yet.')

    content.remove()
    app.frame(reply())
    await app.settle(10)
    t.ok(unseenQuestions(CALL), 'questions came while the tab was shut: its dot')
    document.body.append(content)
    renderQuestions(content, ctx)
    t.absent(unseenQuestions(CALL), 'seen once the tab shows them')

    const ids = (selector) =>
      [...content.querySelectorAll(selector + ' > .question')].map((item) => item.dataset.id)
    const [open, answered] = content.querySelectorAll('.questions__list')
    t.alike(
      [...open.children].map((item) => item.dataset.id),
      [id(1), id(2), id(3), id(4)],
      'pinned first, then the open ones as the worker sorted them'
    )
    t.alike(
      [...answered.children].map((item) => item.dataset.id),
      [id(5)],
      'then the answered'
    )
    t.ok(content.querySelector('.questions__hidden').hidden === false)
    t.alike(ids('.questions__hidden .questions__list'), [id(6)], 'hidden ones fold at the end')
    const row = (n) => content.querySelector(`.question[data-id="${id(n)}"]`)
    t.is(row(1).querySelector('.question__pinned').textContent, 'Pinned')
    t.is(
      row(3).querySelector('.question__by').textContent,
      'You, anonymously',
      'only the asker sees it is theirs'
    )
    t.is(row(4).querySelector('.question__by').textContent, 'You')
    t.is(row(2).querySelector('.question__by').textContent, 'Bo')
    const vote = row(2).querySelector('.question__vote')
    t.is(vote.getAttribute('aria-pressed'), 'true', 'my upvote is pressed')
    t.is(vote.getAttribute('aria-label'), 'Upvote (3)')
    vote.click()
    t.alike(
      sentOf('question-vote').at(-1),
      {
        type: 'question-vote',
        roomId: ROOM,
        callId: CALL,
        id: id(2),
        up: false
      },
      'pressed again, it is taken back'
    )
    t.is(content.querySelectorAll('.question__act').length, 0, 'a member has no marks')
    t.ok(row(4).querySelector('.question__withdraw'), 'but withdraws a question of their own')
    t.absent(row(3).querySelector('.question__withdraw'), 'never an anonymous one')
    row(4).querySelector('.question__withdraw').click()
    t.alike(sentOf('question-mark').at(-1), {
      type: 'question-mark',
      roomId: ROOM,
      callId: CALL,
      id: id(4),
      hidden: true
    })
    t.ok(content.querySelector('.question-new__anon').hidden, 'no anonymous asking with no host in')

    app.frame(reply({ moderates: true, anonymous: true }))
    await app.settle(10)
    const acts = (n) =>
      [...row(n).querySelectorAll('.question__act')].map((b) => [
        b.getAttribute('aria-label'),
        b.getAttribute('aria-pressed')
      ])
    t.alike(
      acts(5),
      [
        ['Answered', 'true'],
        ['Pin', 'false'],
        ['Hide', null]
      ],
      'a host marks answered, pins and hides'
    )
    t.is(acts(6)[2][0], 'Show', 'and shows a hidden one again')
    row(1).querySelector('[data-act="pinned"]').click()
    t.is(sentOf('question-mark').at(-1).pinned, false, 'Pin pressed again unpins')
    row(5).querySelector('[data-act="answered"]').click()
    t.is(sentOf('question-mark').at(-1).answered, false)

    const anon = content.querySelector('.question-new__anon')
    t.absent(anon.hidden, 'anonymous asking, now that it can be relayed')
    t.ok(anon.textContent.includes('A host’s app passes it on.'))
    const input = content.querySelector('.question-new__input')
    const send = content.querySelector('.question-new__send')
    t.ok(send.disabled, 'nothing to send yet')
    input.value = '  Why   Friday? '
    input.dispatchEvent(new globalThis.Event('input'))
    anon.querySelector('input').checked = true
    app.frame(reply({ moderates: true, anonymous: false }))
    await app.settle(10)
    t.absent(anon.hidden, 'a ticked box stays in sight when the host leaves')
    t.ok(anon.querySelector('input').checked, 'and is never unticked behind the asker’s back')
    const enter = new globalThis.Event('keydown')
    enter.key = 'Enter'
    input.dispatchEvent(enter)
    input.dispatchEvent(enter)
    t.is(sentOf('question-ask').length, 1, 'a second Enter while it waits sends nothing')
    const asked = sentOf('question-ask').at(-1)
    t.alike(
      { ...asked, request: typeof asked.request },
      {
        type: 'question-ask',
        roomId: ROOM,
        request: 'string',
        callId: CALL,
        text: 'Why   Friday?',
        anon: true
      },
      'Enter asks, anonymously when ticked'
    )
    t.ok(input.readOnly, 'while a host’s app passes it on, the line waits')
    t.is(
      anon.querySelector('.question-new__hint').textContent,
      'Waiting for a host’s app to pass it on…'
    )
    app.frame({ type: 'question-asked', roomId: ROOM, request: asked.request, id: id(7) })
    await app.settle(10)
    t.is(input.value, '', 'asked: the line is clear')
    t.absent(anon.querySelector('input').checked)

    input.value = 'Again?'
    input.dispatchEvent(new globalThis.Event('input'))
    send.click()
    const again = sentOf('question-ask').at(-1)
    app.frame({
      type: 'error',
      request: 'question-ask',
      roomId: ROOM,
      message: 'Anonymous questions need a host or a moderator in the call'
    })
    await app.settle(10)
    t.is(again.anon, false)
    t.is(input.value, 'Again?', 'a refused question stays in the line')
    t.is(
      document.getElementById('toasts').textContent,
      'Anonymous questions need a host or a moderator in the call'
    )
  }
)

test(
  'after the call: the Questions tab, its moment and the transcript’s mark',
  { skip: isBare },
  async (t) => {
    const { app, sentOf } = await booted(t)
    const events = await app.load('js/events.js')
    events.emit('open-notes', { roomId: ROOM, callId: CALL })
    await app.settle(20)
    app.frame({
      type: 'notes',
      roomId: ROOM,
      callId: CALL,
      startedAt: Date.now() - 3600000,
      endedAt: Date.now() - 1800000,
      people: [{ key: ME }, { key: BO }],
      segments: [{ key: BO, startMs: 60000, endMs: 62000, text: 'Friday, because of the review.' }],
      marks: [
        { kind: 'decision', id: 'd1', momentMs: 30000, text: 'Ship it', by: ME },
        { kind: 'question', id: id(5), momentMs: 65000, text: 'Question 5', by: BO },
        { kind: 'question', id: id(3), momentMs: 70000, text: 'Question 3', by: '' }
      ],
      polls: [],
      questions: LIST,
      meeting: null,
      minutes: null
    })
    await app.settle(20)
    t.ok(
      sentOf('get-questions').some((m) => m.callId === CALL),
      'the notes ask for the questions'
    )
    app.frame(reply({ moderates: true }))
    const tab = [...document.querySelectorAll('.notes__tab')].find(
      (b) => b.textContent === 'Questions'
    )
    t.ok(tab, 'a Questions tab')
    tab.click()
    await app.settle(10)
    const pane = document.querySelector('.notes__body')
    t.ok(pane.querySelector('.question-new'), 'people can still ask')
    t.ok(pane.querySelector('.question-new__anon').hidden, 'but not anonymously')
    t.ok(pane.querySelector('[data-act="answered"]'), 'and a host marks')
    const moment = pane.querySelector('.question__moment')
    t.is(moment.textContent, 'Answered at 1:05', 'answered during the call: its moment')
    moment.click()
    await app.settle(10)
    const marks = [...document.querySelectorAll('.notes-mark')]
    t.alike(
      marks.map((m) => m.querySelector('.notes-mark__kind').textContent),
      ['Decision', 'Question answered', 'Question answered'],
      'the transcript names each mark'
    )
    t.ok(marks[1].classList.contains('is-found'), 'and opens on that question')
    t.is(marks[1].querySelector('.notes-mark__by').textContent, 'asked by Bo')
    t.is(marks[2].querySelector('.notes-mark__by').textContent, 'asked anonymously')
    t.is(marks[0].querySelector('.notes-mark__by').textContent, 'marked by Ana')

    const { documentOf } = await app.load('js/views/notes/document.js')
    const doc = documentOf(
      { ...reply(), people: [], segments: [], marks: [], polls: [], questions: [] },
      ROOM,
      CALL,
      {
        open: {},
        shared: null,
        chapters: { listOf: () => [] }
      }
    )
    t.alike(
      doc.questions.map((q) => [q.text, q.by, q.votes, q.answered, q.at]),
      [
        ['Question 5', 'Bo', 2, true, '1:05'],
        ['Question 1', 'Bo', 1, false, ''],
        ['Question 2', 'Bo', 3, false, ''],
        ['Question 3', 'Anonymous', 0, false, ''],
        ['Question 4', 'Ana', 0, false, '']
      ],
      'the minutes: answered first, then open, never a hidden one'
    )
  }
)

test('the call’s Questions: what fails says so', { skip: isBare }, async (t) => {
  const { app, sentOf } = await booted(t)
  const { renderQuestions } = await app.load('js/views/call/questions.js')
  const content = document.createElement('div')
  document.body.append(content)
  const ctx = { roomId: ROOM, callId: CALL, who: () => ({}), people: () => [ME, BO] }
  renderQuestions(content, ctx)
  app.frame({
    type: 'error',
    request: 'get-questions',
    roomId: ROOM,
    message: 'Not a call of this room'
  })
  await app.settle(10)
  const empty = content.querySelector('.questions__empty')
  t.absent(empty.hidden, 'a list that couldn’t be read is not shown as empty')
  t.is(empty.textContent, 'Questions couldn’t be read. Open the tab again.')
  const asked = sentOf('get-questions').length
  renderQuestions(content, ctx)
  t.is(sentOf('get-questions').length, asked + 1, 'opening the tab again asks again')
  app.frame(reply())
  await app.settle(10)
  app.frame({
    type: 'error',
    request: 'question-vote',
    roomId: ROOM,
    message: 'You’re muted in this room'
  })
  await app.settle(10)
  t.is(document.getElementById('toasts').textContent, 'You’re muted in this room', 'a refused vote')
  app.frame({ type: 'error', request: 'question-mark', roomId: ROOM })
  await app.settle(10)
  t.is(
    document.getElementById('toasts').textContent,
    'Couldn’t do that. Try again.',
    'a refused mark, even with no reason given'
  )
  const hidden = content.querySelector(`.question[data-id="${id(6)}"] .question__vote`)
  t.ok(hidden.disabled, 'a hidden question takes no upvote')
  app.frame(reply({ anonymous: true }))
  await app.settle(10)
  t.absent(content.querySelector('.question-new__anon').hidden, 'a host is in: anonymous asking')
  const input = content.querySelector('.question-new__input')
  const box = content.querySelector('.question-new__anon input')
  input.value = 'Anyone?'
  input.dispatchEvent(new globalThis.Event('input'))
  box.checked = true
  content.querySelector('.question-new__send').click()
  t.alike(
    sentOf('question-ask').map((m) => m.anon),
    [true],
    'the tick goes with the question'
  )
  app.frame({
    type: 'error',
    request: 'question-ask',
    roomId: ROOM,
    message: 'Nobody in the call took the question yet. It may still show up'
  })
  await app.settle(10)
  t.is(input.value, '', 'a question that may still land is not left to send twice')
  t.absent(box.checked, 'nor its tick')
})

test(
  'a change to the questions is read again, in the call and after it',
  { skip: isBare },
  async (t) => {
    const { app, sentOf } = await booted(t)
    const OTHER = 'f'.repeat(64)
    const asked = () => sentOf('get-questions').map((m) => m.roomId + ' ' + m.callId)
    const events = await app.load('js/events.js')
    events.emit('open-call', { roomId: ROOM })
    await app.settle(20)
    document.querySelector('.lobby__join').click()
    await app.settle(20)
    app.frame({ type: 'call', roomId: ROOM, people: [{ key: ME, me: true }], callId: CALL })
    app.frame({ type: 'call', roomId: OTHER, people: [{ key: BO }], callId: 'c-other' })
    await app.settle(10)
    let before = asked().length
    app.frame({ type: 'questions-changed', roomId: OTHER })
    app.frame({ type: 'questions-changed', roomId: ROOM })
    await app.settle(10)
    t.alike(asked().slice(before), [ROOM + ' ' + CALL], 'in the call: its own call, once')
    events.emit('leave-call')
    await app.settle(10)

    const EARLIER = '100000000000001-0a0b0c0d'
    events.emit('open-notes', { roomId: ROOM, callId: EARLIER })
    await app.settle(20)
    before = asked().length
    app.frame({ type: 'questions-changed', roomId: OTHER })
    app.frame({ type: 'questions-changed', roomId: ROOM })
    await app.settle(10)
    t.alike(
      asked().slice(before),
      [ROOM + ' ' + EARLIER],
      'after the call: the call the notes show, once'
    )
  }
)
