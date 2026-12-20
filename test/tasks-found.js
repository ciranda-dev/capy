const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const ROOM = 'e'.repeat(64)
const CALL = '001760850000000-0a1b2c3d'
const OTHER_CALL = '001760860000000-0a1b2c3e'
const BEA = 'b'.repeat(64)

function decode(data) {
  try {
    return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
  } catch {
    return null
  }
}

async function start(t, found) {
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
  localStorage.setItem('capy:found:' + CALL, JSON.stringify(found))
  localStorage.setItem('capy:found:index', JSON.stringify([CALL]))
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
    members: [{ key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true, role: 'owner' }]
  })
  await app.settle(20)
  const sent = (type) =>
    app.ipc.sent.map(({ data }) => decode(data)).filter((m) => m?.type === type)
  const toAi = (t) =>
    app.ipc.sent
      .filter(({ worker }) => worker === '/workers/qvac.js')
      .map(({ data }) => decode(data))
      .filter((m) => m?.t === t)
  const fromAi = (message) => app.ipc.ai(new TextEncoder().encode(JSON.stringify(message)))
  const state = await app.load('js/views/chat/state.js')
  return { app, sent, toAi, fromAi, room: () => state.rooms.get(ROOM) }
}

const task = (id, title, fields = {}) => ({
  id,
  title,
  owner: '',
  due: '',
  dueAt: 0,
  done: false,
  callId: CALL,
  meetingId: '',
  momentMs: null,
  at: 1,
  by: ME,
  ...fields
})

test(
  'should say what the AI found waits, and find duplicate tasks for a person to merge (16j, 16k)',
  { skip: isBare },
  async (t) => {
    const { app, sent, toAi, fromAi, room } = await start(t, {
      roomId: ROOM,
      decisions: [{ id: 'decision:1:x', kind: 'decision', text: 'Ship on Friday', momentMs: 1 }],
      tasks: [
        { id: 'task:2:y', kind: 'task', title: 'Order the badges', momentMs: 2 },
        { id: 'task:3:z', kind: 'task', title: 'Take a bath tomorrow', momentMs: 3 }
      ],
      questions: null,
      scanned: true
    })
    app.frame({
      type: 'tasks',
      roomId: ROOM,
      tasks: [
        task('t1', 'Take a bath tomorrow', { due: 'tomorrow' }),
        task('t2', 'Take a shower tomorrow', { owner: ME }),
        task('t3', 'Improve internet connection'),
        task('t4', 'Book the demo room', { callId: OTHER_CALL })
      ]
    })
    await app.settle(20)
    const tasks = await app.load('js/views/chat/tasks.js')
    const panel = () => document.querySelector('aside.tasks')
    const $ = (selector) => panel().querySelector(selector)
    tasks.renderTasks(room())
    await app.settle(5)

    t.is(
      $('.found-waiting .found-waiting__text')?.textContent,
      '1 task the AI found is waiting',
      'what the AI found waits, above the list'
    )
    t.ok($('.found-waiting .follow-ai'), 'under the AI mark')

    const find = $('.tasks__find')
    t.ok(find && !find.disabled, 'Find duplicates, with two open tasks of one call')
    find.click()
    await app.settle(5)
    t.is($('.task-dupes__line .found-waiting__text')?.textContent, 'Looking for duplicates…')
    t.ok($('.tasks__find').disabled, 'one look at a time')
    const asked = toAi('status').at(-1)
    t.ok(asked, 'it asks the AI worker what is on this computer')
    fromAi({
      t: 'status',
      asr: { downloaded: [] },
      llm: { downloaded: [] },
      embed: { model: 'EMBEDDINGGEMMA_300M_Q4_0', cached: true, downloaded: [] },
      memory: 16e9
    })
    await app.settle(5)
    const similar = toAi('similar').at(-1)
    t.ok(similar, 'and which tasks may be the same')
    t.alike(similar.groups.length, similar.texts.length, 'each with the call it is of')
    t.absent(
      similar.texts.includes('Book the demo room'),
      'a task alone in its call is not compared'
    )
    const bath = similar.texts.indexOf('Take a bath tomorrow')
    const shower = similar.texts.indexOf('Take a shower tomorrow')
    fromAi({ t: 'similar', id: similar.id, pairs: [{ a: bath, b: shower, score: 0.924 }] })
    await app.settle(5)
    const card = $('.task-dupe')
    t.ok(card, 'the pair is offered')
    t.ok(card.querySelector('.follow-ai'), 'as the AI’s')
    t.is(
      card.querySelector('.task-dupe__head').textContent.includes('These may be the same task'),
      true
    )
    t.ok(
      card.textContent.includes('Keeping one removes the other for everyone in the room.'),
      'saying what keeping one does'
    )
    t.alike(
      [...card.querySelectorAll('.task-dupe__title')].map((node) => node.textContent),
      ['Take a bath tomorrow', 'Take a shower tomorrow']
    )
    t.alike(sent('set-task'), [], 'nothing changed before a click')

    const keep = [...card.querySelectorAll('.task-dupe__row')][0].querySelector('.task-dupe__keep')
    t.is(keep.textContent, 'Keep this one')
    keep.click()
    await app.settle(5)
    t.alike(
      sent('set-task').map((m) => m.task),
      [
        { id: 't1', owner: ME },
        { id: 't2', deleted: true }
      ],
      'what only the other had comes over, then the other is removed'
    )
    t.is($('.task-dupes__line .found-waiting__text')?.textContent, 'No duplicates left.')

    find.click()
    await app.settle(5)
    const again = toAi('similar').at(-1)
    t.not(again.id, similar.id)
    fromAi({ t: 'similar', id: again.id, pairs: [{ a: bath, b: shower, score: 0.924 }] })
    await app.settle(5)
    const before = sent('set-task').length
    const no = $('.task-dupe .task-dupe__no')
    no.click()
    await app.settle(5)
    t.is(sent('set-task').length, before, 'not the same: nothing changes')
    t.absent($('.task-dupe'), 'and the pair goes')
    find.click()
    await app.settle(5)
    const third = toAi('similar').at(-1)
    fromAi({ t: 'similar', id: third.id, pairs: [{ a: bath, b: shower, score: 0.924 }] })
    await app.settle(5)
    t.is(
      $('.task-dupes__line .found-waiting__text')?.textContent,
      'No duplicates found.',
      'nor offered again'
    )

    $('.task-dupes__line .found-waiting__review').click()
    fromAi({
      t: 'status',
      asr: { downloaded: [] },
      llm: { downloaded: [] },
      embed: { cached: false, downloaded: [] },
      memory: 16e9
    })
    await app.settle(5)
    const statuses = toAi('status').length
    find.click()
    await app.settle(5)
    t.is(toAi('status').length, statuses, 'what the worker said last is what it knows')
    t.ok(
      $('.task-dupes__line .found-waiting__text')?.textContent.startsWith(
        'Finding duplicates needs the model'
      ),
      'no model here: it says so'
    )
    t.is(toAi('similar').length, 3, 'and asks nothing more')
    t.absent(
      toAi('load').some((m) => m.kind === 'embed'),
      'nor loads one'
    )
  }
)

test(
  'should say what the AI found waits above an empty Decisions log (16j)',
  { skip: isBare },
  async (t) => {
    const { app, room } = await start(t, {
      roomId: ROOM,
      decisions: [
        { id: 'decision:1:x', kind: 'decision', text: 'Ship on Friday', momentMs: 1 },
        { id: 'decision:2:y', kind: 'decision', text: 'Use the old logo', momentMs: 2 }
      ],
      tasks: [],
      questions: null,
      scanned: true
    })
    const decisions = await app.load('js/views/chat/decisions.js')
    decisions.renderDecisions(room())
    app.frame({ type: 'decisions', roomId: ROOM, groups: [], meetings: [] })
    await app.settle(5)
    const panel = document.querySelector('aside.decisions')
    t.is(
      panel.querySelector('.found-waiting__text')?.textContent,
      '2 decisions the AI found are waiting'
    )
    const empty = [...panel.querySelectorAll('.members__empty')].map((node) => node.textContent)
    t.alike(empty, [
      'Nothing decided yet. In a call, press Decision (the flag) in the call’s bar, or add one the AI found.',
      'A decision the minutes mention is the AI’s words: it is here once someone adds it.'
    ])
    app.frame({
      type: 'decisions',
      roomId: ROOM,
      groups: [
        {
          callId: CALL,
          title: 'Call',
          startedAt: 1760850000000,
          decisions: [{ id: 'd1', text: 'Ship on Friday', momentMs: 1, by: ME }]
        }
      ],
      meetings: []
    })
    await app.settle(5)
    t.is(
      panel.querySelector('.found-waiting__text')?.textContent,
      '1 decision the AI found is waiting'
    )
    t.ok(panel.querySelector('.decision'), 'and the decision is in the log')
  }
)

test(
  'should say who assigned a task, when it is someone else than its owner (3b)',
  { skip: isBare },
  async (t) => {
    const { app, room } = await start(t, {
      roomId: ROOM,
      decisions: [],
      tasks: [],
      questions: null,
      scanned: true
    })
    app.frame({
      type: 'members',
      roomId: ROOM,
      members: [
        { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true, role: 'owner' },
        { key: BEA, name: 'Bea', tag: 'bbbb', look: 2, role: 'member' }
      ]
    })
    app.frame({
      type: 'tasks',
      roomId: ROOM,
      tasks: [
        task('t1', 'Send the deck', { owner: ME, assignedBy: BEA }),
        task('t2', 'Book the room', { owner: BEA, assignedBy: ME }),
        task('t3', 'Write the notes', { owner: ME, assignedBy: ME }),
        task('t4', 'Order the badges', { owner: ME })
      ]
    })
    await app.settle(20)
    const tasks = await app.load('js/views/chat/tasks.js')
    tasks.renderTasks(room())
    await app.settle(5)
    const by = (id) =>
      document.querySelector('aside.tasks .task[data-id="' + id + '"] .task__by')?.textContent ??
      null
    t.is(by('t1'), 'Assigned by Bea')
    t.is(by('t2'), 'Assigned by you')
    t.is(by('t3'), null, 'not for a task its owner took')
    t.is(by('t4'), null, 'nor one an older app wrote')
  }
)
