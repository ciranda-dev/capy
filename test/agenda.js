const test = require('brittle')
const fs = require('fs')
const path = require('path')
const rules = require('capy-worker/lib/rules')

// The pure side of the call's agenda (renderer/js/views/call/agenda-model.js). It is an ES module
// with no imports, so it is read and evaluated here, as test/shared-notes.js does
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'agenda-model.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [
  'timerOf',
  'itemTime',
  'started',
  'ended',
  'undiscussed',
  'voteFor',
  'tallyOf',
  'votedBy',
  'nextUndone',
  'moved',
  'completed',
  'movedOn',
  'ending',
  'added',
  'clockText',
  'cleanAgenda',
  'sendable'
]
// eslint-disable-next-line no-new-func
const m = new Function(SOURCE + `\nreturn { ${NAMES.join(', ')} }`)()

const MIN = 60000
const item = (id, minutes, extra = {}) => ({
  id,
  title: 'Item ' + id,
  minutes,
  owner: null,
  notes: '',
  done: false,
  spent: 0,
  ...extra
})
const agenda = (items, current = -1, since = 0) => ({ items, current, since })

test('should count an item down to its minutes and say when it runs over', (t) => {
  t.is(m.timerOf(null, 0), null)
  t.is(m.timerOf(agenda([item('a', 5)]), 0), null, 'none on')
  t.is(m.timerOf({ items: [], current: 0, since: 0 }, 0), null, 'one that is not there')
  const now = 1000000
  const on = agenda([item('a', 5, { spent: MIN })], 0, now - 2 * MIN)
  const timer = m.timerOf(on, now)
  t.is(timer.elapsed, 3 * MIN, 'what it ran before and since')
  t.is(timer.left, 2 * MIN)
  t.absent(timer.over)
  t.is(timer.overBy, 0)
  const over = m.timerOf(agenda([item('a', 5)], 0, now - 15 * MIN), now)
  t.ok(over.over)
  t.is(over.overBy, 10 * MIN, 'Standup: 10 min over')
  t.is(over.left, 0)
  const free = m.timerOf(agenda([item('a', 0)], 0, now - 15 * MIN), now)
  t.absent(free.over, 'an item with no minutes never runs over')
  t.is(free.left, 0)
  t.is(free.overBy, 0)
  t.is(
    m.timerOf(agenda([item('a', 5)], 0, now + 5000), now).elapsed,
    0,
    'a clock ahead of this one'
  )
})

test('should say how an item reads in the list', (t) => {
  const now = 10 * MIN
  const items = [
    item('a', 5, { done: true, spent: 4 * MIN }),
    item('b', 5, { spent: 2 * MIN }),
    item('c', 5),
    item('d', 0),
    item('e', 5, { done: true, spent: 9 * MIN }),
    item('f', 0, { spent: MIN })
  ]
  const one = agenda(items, 1, now - MIN)
  t.alike(m.itemTime(one, 0, now), { kind: 'spent', ms: 4 * MIN, planned: 5 * MIN })
  t.alike(m.itemTime(one, 1, now), { kind: 'left', ms: 2 * MIN }, 'the one on counts down')
  t.alike(m.itemTime(one, 2, now), { kind: 'plan', ms: 5 * MIN })
  t.alike(m.itemTime(one, 3, now), { kind: 'none', ms: 0 })
  t.alike(m.itemTime(one, 4, now), { kind: 'over-done', ms: 9 * MIN, planned: 5 * MIN })
  t.alike(m.itemTime(one, 5, now), { kind: 'spent', ms: MIN, planned: 0 }, 'ran with no plan')
  const late = agenda(items, 1, now - 5 * MIN)
  t.alike(m.itemTime(late, 1, now), { kind: 'over', ms: 2 * MIN }, '7 minutes of 5')
})

test('should know when the agenda started, ended and what it left', (t) => {
  t.absent(m.started(null))
  t.absent(m.started(agenda([item('a', 5)])))
  t.ok(m.started(agenda([item('a', 5, { done: true })])))
  t.ok(m.started(agenda([item('a', 5, { spent: 1 })])))
  t.absent(m.ended(null))
  t.absent(m.ended(agenda([item('a', 5)])), 'never started')
  t.absent(m.ended(agenda([item('a', 5, { done: true })], 0, 5)), 'one is on')
  t.ok(m.ended(agenda([item('a', 5, { done: true }), item('b', 5)])))
  t.alike(m.undiscussed(null), [])
  t.alike(
    m.undiscussed(agenda([item('a', 5, { done: true }), item('b', 5)])).map((x) => x.id),
    ['b']
  )
})

test('should count the votes to move on for the item on and its stint only', (t) => {
  t.is(m.voteFor(null), null)
  t.is(m.voteFor(agenda([item('a', 5)])), null)
  t.is(m.voteFor({ items: [], current: 0, since: 0 }), null)
  const on = agenda([item('a', 5), item('b', 5)], 1, 777)
  t.alike(m.voteFor(on), { item: 'b', since: 777 })
  const people = (votes) => votes.map((moveOn, i) => ({ key: 'k' + i, moveOn, me: i === 0 }))
  const vote = { item: 'b', since: 777 }
  const none = m.tallyOf(on, people([null, null, null]))
  t.alike(none, { voters: [], total: 3, needed: 2, reached: false })
  const one = m.tallyOf(on, people([vote, null, null]))
  t.is(one.voters.length, 1)
  t.absent(one.reached, 'one of three is not more than half')
  const two = m.tallyOf(on, people([vote, null, vote]))
  t.alike(two.voters, ['k0', 'k2'])
  t.ok(two.reached, 'two of three is')
  t.absent(m.tallyOf(on, people([vote, null])).reached, 'one of two is not')
  t.ok(m.tallyOf(on, people([vote, vote])).reached, 'both of two are')
  t.ok(m.tallyOf(on, people([vote])).reached, 'alone, your vote is enough')
  const stale = m.tallyOf(
    on,
    people([{ item: 'a', since: 777 }, { item: 'b', since: 1 }, undefined])
  )
  t.is(stale.voters.length, 0, 'a vote for another item or another stint counts for nothing')
  t.alike(m.tallyOf(agenda([item('a', 5)]), people([vote])), {
    voters: [],
    total: 1,
    needed: 1,
    reached: false
  })
  t.absent(m.tallyOf(on, []).reached, 'nobody in the call')
  t.ok(m.votedBy(on, people([vote, null]), 'k0'))
  t.absent(m.votedBy(on, people([vote, null]), 'k1'))
})

test('should move the agenda the way each button says, and the same way on every device', (t) => {
  const items = [item('a', 5), item('b', 5), item('c', 5)]
  const base = agenda(items, 0, 1000)
  const now = 1000 + 2 * MIN
  const go = m.moved(base, 2, now)
  t.is(go.current, 2)
  t.is(go.since, now)
  t.is(go.items[0].spent, 2 * MIN, 'the time on the one left is kept')
  t.is(base.items[0].spent, 0, 'the old state is not touched')
  t.alike(Object.keys(go.items[0]).sort(), [
    'done',
    'id',
    'minutes',
    'notes',
    'owner',
    'spent',
    'title'
  ])
  const cold = m.moved(agenda(items), 1, now)
  t.is(cold.items[0].spent, 0, 'nothing ran before')
  t.is(cold.current, 1)
  const stop = m.moved(base, -1, now)
  t.is(stop.current, -1)
  t.is(stop.since, 0)

  const done = m.completed(base, 0, now)
  t.ok(done.items[0].done)
  t.is(done.current, 1, 'the next that is not done goes on')
  const wrap = m.completed(
    agenda([item('a', 5, { done: true }), item('b', 5), item('c', 5)], 2, 1000),
    2,
    now
  )
  t.is(wrap.current, 1, 'back to one that was skipped')
  const last = m.completed(agenda([item('a', 5, { done: true }), item('b', 5)], 1, 1000), 1, now)
  t.is(last.current, -1, 'the agenda ends')
  t.is(last.since, 0)
  t.is(m.nextUndone(agenda([item('a', 5, { done: true })]), 0), -1)

  // The vote passing checks the item off and goes on, whoever's device writes it
  t.alike(m.movedOn(base, now), m.completed(base, 0, now), 'the same state from every device')
  const left = m.ending(base, now)
  t.is(left.current, -1)
  t.absent(left.items[0].done, 'ending leaves the item as it was')
  t.is(left.items[0].spent, 2 * MIN)
})

test('should add an item, up to thirty', (t) => {
  const first = m.added(null, item('a', 5))
  t.alike(
    first.items.map((x) => x.id),
    ['a']
  )
  t.is(first.current, -1)
  t.is(first.since, 0)
  const next = m.added(agenda([item('a', 5)], 0, 9), item('b', 5))
  t.alike(
    next.items.map((x) => x.id),
    ['a', 'b']
  )
  t.is(next.current, 0)
  t.is(next.since, 9)
  const full = agenda(Array.from({ length: 30 }, (_, i) => item('i' + i, 1)))
  t.is(m.added(full, item('x', 1)), null)
  t.is(rules.agendaOf(next.items).length, 2, 'what the worker takes')
})

test('should write a time as m:ss, or h:mm:ss from an hour', (t) => {
  t.is(m.clockText(0), '0:00')
  t.is(m.clockText(59400), '0:59')
  t.is(m.clockText(61000), '1:01')
  t.is(m.clockText(3600000), '1:00:00')
  t.is(m.clockText(3725000), '1:02:05')
  t.is(m.clockText(-5), '0:00')
})

test('a row that came broken from a peer is left out of what goes to the room, never refused there', (t) => {
  const KEY = 'a'.repeat(64)
  const raw = {
    items: [
      { id: 'a1', title: 'Roadmap', minutes: 5, owner: KEY, notes: '', done: true, spent: 1000 },
      null,
      { id: 'b2', title: '   ', minutes: 5 },
      { id: 'c3', title: 'Hiring', minutes: 1e9, owner: 'not-a-key', notes: 7 },
      { id: 'c3', title: 'Twice', minutes: 1 },
      { id: 'bad id!', title: 'Odd id', minutes: 1 },
      { id: 'd4', title: 'Budget', minutes: 10 }
    ],
    current: 1, // the broken one was on
    since: 5000
  }
  const agenda = m.cleanAgenda(raw)
  t.is(agenda.items.length, 7, 'the tab still shows every row, the broken one in its place')
  t.alike(
    m.undiscussed(agenda).map((item) => item.title),
    ['   ', 'Hiring', 'Twice', 'Odd id', 'Budget'],
    'a broken row is not offered for the next meeting'
  )
  const sent = m.sendable(m.moved(agenda, 1, 9000))
  t.alike(
    sent.items.map((item) => item.id),
    ['a1', 'c3', 'd4'],
    'only rows the room takes go'
  )
  t.is(sent.items[1].owner, null, 'an owner that is no identity is nobody')
  t.is(sent.items[1].minutes, 240, 'minutes within what the room takes')
  t.is(sent.current, 1, 'the broken row that was on gives way to the next one not done')
  t.execution(() => rules.callAgendaOf(sent), 'the room takes it')

  const good = {
    items: [
      { id: 'a1', title: 'Roadmap', minutes: 5, owner: KEY, notes: 'n', done: false, spent: 0 },
      { id: 'b2', title: 'Budget', minutes: 10, owner: null, notes: '', done: false, spent: 0 }
    ],
    current: 1,
    since: 7000
  }
  t.alike(m.sendable(good), good, 'a valid agenda goes as it is')
})
