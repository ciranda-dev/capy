const test = require('brittle')
const fs = require('fs')
const path = require('path')
const tasks = require('capy-worker/lib/tasks')

// The pure side of the canvas's boards (renderer/js/views/call/canvas/boards.js and
// templates.js). They are ES modules with no imports but templates.js's of boards.js, so they are
// read and evaluated here together, as test/shared-notes.js does for the notes
const DIR = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'canvas')
const SOURCE = ['boards.js', 'templates.js']
  .map((name) => fs.readFileSync(path.join(DIR, name), 'utf8'))
  .join('\n')
  .replace(/^import [^;]*? from '[^']+'\n/gm, '')
  .replace(/^export /gm, '')
const NAMES = [
  'containerAt',
  'insideOf',
  'laneOf',
  'cardsIn',
  'stack',
  'laneState',
  'isDone',
  'doneLane',
  'tagOf',
  'taskIdOf',
  'taskTitle',
  'taskOfCard',
  'syncTasks',
  'voteId',
  'readyId',
  'tally',
  'readyOf',
  'allReady',
  'countdownLeft',
  'revealPlaces',
  'nextInColumn',
  'markdown',
  'templates',
  'instantiate',
  'extentOf',
  'mindmapParts',
  'reactId',
  'reactionsOf',
  'commentsOf',
  'REACTIONS',
  'themeLayout',
  'DOTS',
  'RETRO',
  'LANE_HEAD',
  'FRAME_HEAD'
]
// eslint-disable-next-line no-new-func
const boards = new Function(SOURCE + '\nreturn { ' + NAMES.join(', ') + ' }')()

const BOARD = '001760000000000-0a1b2c3d'
const ANA = 'a'.repeat(64)
const BRUNO = 'b'.repeat(64)
const tr = (text, vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? vars[name] : all)) : text

function lane(id, x, extra = {}) {
  return { id, data: { type: 'lane', x, y: 0, w: 300, h: 760, z: -900, text: id, ...extra } }
}

function card(id, x, y, extra = {}) {
  return { id, data: { type: 'card', x, y, w: 268, h: 60, z: 1, text: id, ...extra } }
}

test('should say which lane a card is in, its order, and stack a lane', (t) => {
  const list = [
    lane('todo', 0),
    lane('done', 324, { done: true }),
    card('c1', 16, 200),
    card('c2', 16, 80)
  ]
  t.is(boards.laneOf(list[2].data, list).id, 'todo')
  t.is(boards.laneOf({ x: 900, y: 0, w: 10, h: 10 }, list), null, 'outside every lane')
  t.alike(
    boards.cardsIn(list[0], list).map((item) => item.id),
    ['c2', 'c1'],
    'top first'
  )
  const { places, h } = boards.stack(list[0], boards.cardsIn(list[0], list))
  t.alike(places, [
    { id: 'c2', x: 16, y: boards.LANE_HEAD },
    { id: 'c1', x: 16, y: boards.LANE_HEAD + 70 }
  ])
  t.is(h, 760, 'room enough')
  const tall = boards.stack(
    list[0],
    Array.from({ length: 12 }, (_, i) => card('k' + i, 0, 0))
  )
  t.ok(tall.h > 760, 'the lane grows to hold them')
  t.absent(boards.isDone(list[2].data, list))
  t.ok(boards.isDone({ x: 340, y: 10, w: 268, h: 60 }, list))
  t.is(boards.doneLane(list, true).id, 'done')
  t.is(boards.doneLane(list, false).id, 'todo')
  t.is(boards.doneLane([], true), null)
  // the topmost container wins where two overlap
  const frames = [
    { id: 'low', data: { type: 'frame', x: 0, y: 0, w: 100, h: 100, z: -2 } },
    { id: 'high', data: { type: 'frame', x: 0, y: 0, w: 100, h: 100, z: -1 } }
  ]
  t.is(boards.containerAt([50, 50], frames).id, 'high')
  t.is(boards.containerAt([50, 50], frames, undefined, 'high').id, 'low')
})

test('should count a lane against its limit, and its points', (t) => {
  const doing = lane('doing', 0, { limit: 2 })
  const list = [doing, card('a', 16, 60, { points: 3 }), card('b', 16, 130, { points: 5 })]
  t.alike(boards.laneState(doing, list), { count: 2, limit: 2, over: false, points: 8 })
  list.push(card('c', 16, 200, { points: 4 }))
  t.alike(
    boards.laneState(doing, list),
    { count: 3, limit: 2, over: true, points: 8 },
    '4 is no point'
  )
  t.is(boards.laneState(lane('x', 0, { limit: -1 }), []).limit, 0, 'no limit')
})

test('should name a card’s task as the worker does, once per element', (t) => {
  t.is(boards.tagOf('canvas:abc'), tasks.tagOf('canvas:abc'), 'the same tag as the worker')
  const id = boards.taskIdOf(BOARD, 'abc')
  t.ok(tasks.isTaskId(id), 'a task id the worker takes')
  t.is(id, boards.taskIdOf(BOARD, 'abc'), 'the same from every device')
  t.is(boards.taskTitle('  Ship\n the  retro '), 'Ship the retro')
  const end = () => 42
  t.alike(boards.taskOfCard({ text: 'x', owner: ANA, due: '2026-10-30' }, true, end), {
    title: 'x',
    owner: ANA,
    done: true,
    due: '2026-10-30',
    dueAt: 42
  })
  t.alike(boards.taskOfCard({ text: '' }, false, end), {
    title: '…',
    owner: '',
    done: false,
    due: '',
    dueAt: 0
  })
})

test('should keep cards and their tasks together, whichever changed last', (t) => {
  const done = lane('done', 324, { done: true })
  const todo = lane('todo', 0)
  const moved = { ...card('c1', 340, 60, { task: 'T1' }), at: 200, by: ANA }
  const list = [todo, done, moved]
  // ana moved the card to Done after the task's last change: the task follows, from her device
  t.alike(boards.syncTasks(list, [{ id: 'T1', done: false, at: 100 }], ANA), {
    toTasks: [{ id: 'T1', done: true }],
    toCards: []
  })
  t.alike(
    boards.syncTasks(list, [{ id: 'T1', done: false, at: 100 }], BRUNO),
    { toTasks: [], toCards: [] },
    "only from the device that moved it, not from bruno's"
  )
  // the task was opened again later: the card leaves Done, on every device
  t.alike(boards.syncTasks(list, [{ id: 'T1', done: false, at: 300 }], BRUNO), {
    toTasks: [],
    toCards: [{ id: 'c1', done: false }]
  })
  t.alike(
    boards.syncTasks(list, [{ id: 'T1', done: true, at: 300 }], ANA),
    { toTasks: [], toCards: [] },
    'agreeing'
  )
  t.alike(boards.syncTasks(list, [], ANA), { toTasks: [], toCards: [] }, 'no such task')
  const plain = [todo, { ...card('c2', 16, 60), at: 1, by: ANA }]
  t.alike(boards.syncTasks(plain, [{ id: 'T1', done: true, at: 1 }], ANA).toCards, [])
})

test('should count dots for whoever signed them, a few each', (t) => {
  const vote = (key, on, n, by = key) => ({
    id: boards.voteId(key, on),
    data: { type: 'vote', on, n },
    by
  })
  const list = [
    vote(ANA, 's1', 2),
    vote(ANA, 's2', 1),
    vote(BRUNO, 's1', 1),
    // bruno writes a vote named after ana: it isn't counted for anyone
    vote(ANA, 's3', 4, BRUNO),
    // removed and empty ones count for nothing
    { ...vote(BRUNO, 's4', 1), deleted: true },
    vote(BRUNO, 's5', 0),
    vote(BRUNO, 's6', 'x')
  ]
  const ana = boards.tally(list, ANA)
  t.alike(ana.on.get('s1'), { count: 3, mine: 2 })
  t.alike(ana.on.get('s2'), { count: 1, mine: 1 })
  t.is(ana.on.get('s3'), undefined, 'a forged one is nobody’s')
  t.is(ana.used, 3)
  t.is(ana.left, boards.DOTS - 3)
  t.is(boards.tally(list, BRUNO).left, boards.DOTS - 1)
  // more than DOTS in all: only the first DOTS count, in one order on every device
  const greedy = [vote(ANA, 'a', 4), vote(ANA, 'b', 4), vote(ANA, 'c', 9)]
  const capped = boards.tally(greedy, ANA)
  t.is(capped.used, boards.DOTS)
  t.alike(capped.on.get('a'), { count: 4, mine: 4 })
  t.alike(capped.on.get('b'), { count: 1, mine: 1 })
  t.is(capped.on.get('c'), undefined)
  t.is(boards.tally(greedy, BRUNO).used, 0)
})

test('should show a retro’s notes when everyone in the call is ready, or the countdown ends', (t) => {
  const ready = (key, value, count, by = key) => ({
    id: boards.readyId(key),
    data: { type: 'ready', ready: value, count },
    by
  })
  const list = [ready(ANA, true, 2), ready(BRUNO, false, 1), ready(BRUNO, true, 9, ANA)]
  const marks = boards.readyOf(list)
  t.alike(marks.get(ANA), { ready: true, count: 2 })
  t.alike(marks.get(BRUNO), { ready: false, count: 1 }, 'only his own mark speaks for him')
  t.absent(boards.allReady([ANA, BRUNO], marks), 'bruno is still writing')
  t.ok(boards.allReady([ANA], marks), 'everyone in the call is ready')
  t.absent(boards.allReady([], marks), 'nobody in the call')
  t.alike(boards.readyOf([{ ...ready(ANA, true, -3) }]).get(ANA), { ready: true, count: 0 })
  t.is(boards.readyOf([{ ...ready(ANA, true, 1), deleted: true }]).size, 0)
  // the countdown, on this computer's clock
  const countdown = { ms: 60000, running: true, elapsedMs: 0 }
  t.is(boards.countdownLeft(countdown, 10000, 0), 50000)
  t.is(boards.countdownLeft(countdown, 90000, 0), 0, 'never under 0')
  t.is(boards.countdownLeft({ ms: 60000, running: false, elapsedMs: 5000 }, 99999, 0), 55000)
  t.is(boards.countdownLeft(null, 1, 0), null)
  t.is(boards.countdownLeft({ running: false }, 1, 0), 0)
})

test('should put the retro’s notes in one grid per column, the same on every device', (t) => {
  const column = { id: 'start', data: { type: 'frame', x: 0, y: 0, w: 640, h: 860, column: true } }
  const note = (id, by, x, y) => ({ id, by, data: { type: 'sticky', x, y, w: 190, h: 150 } })
  const notes = [note('n2', BRUNO, 20, 70), note('n1', ANA, 20, 70), note('n3', ANA, 30, 80)]
  const places = boards.revealPlaces([column], notes)
  t.alike(
    places.map((place) => place.id),
    ['n1', 'n3', 'n2'],
    'by who wrote them, then by id'
  )
  t.is(new Set(places.map((place) => place.x + ',' + place.y)).size, 3, 'none on another')
  t.alike(
    boards.revealPlaces([column], [...notes].reverse()),
    places,
    'whatever order they came in'
  )
  t.alike(boards.revealPlaces([column], [note('far', ANA, 2000, 0)]), [], 'not in a column')
  const spot = boards.nextInColumn(column, [column, ...notes])
  t.ok(spot.y >= boards.FRAME_HEAD, 'under the column’s title')
  t.alike(boards.nextInColumn(column, [column]), { x: 14, y: boards.FRAME_HEAD })
})

test('should write a Kanban as markdown', (t) => {
  const list = [
    lane('Doing', 0, { limit: 2, points: true }),
    lane('Done', 324, { done: true }),
    card('Ship it', 16, 60, {
      owner: ANA,
      due: '2026-10-30',
      labels: ['bug'],
      points: 3,
      checklist: [
        { text: 'tests', done: true },
        { text: 'docs', done: false }
      ]
    }),
    {
      id: 'goal',
      data: { type: 'sticky', goal: true, text: 'Get 1.0.7 out', x: 0, y: -200, w: 10, h: 10 }
    }
  ]
  const text = boards.markdown(list, { title: 'Sprint', nameOf: () => 'Ana', t: tr })
  t.is(
    text,
    [
      '# Sprint',
      '',
      '**Sprint goal:** Get 1.0.7 out',
      '',
      '## Doing (1/2) · 3 pts',
      '',
      '- [ ] Ship it — 3 pts, @Ana, due 2026-10-30, `bug`',
      '  - [x] tests',
      '  - [ ] docs',
      '',
      '## Done (0)',
      '',
      '_No cards_',
      ''
    ].join('\n')
  )
  t.is(boards.markdown([]), '\n', 'nothing to write')
})

test('should make every template, with the same ids on every device', (t) => {
  const list = boards.templates(tr)
  t.is(list.length, 13)
  t.alike(
    list.map((item) => item.id),
    [
      'blank',
      'design',
      'kanban',
      'scrum',
      'retro-ssc',
      'retro-wta',
      'brainstorm',
      'mindmap',
      'timeline',
      'matrix',
      'swot',
      'flowchart',
      'storymap'
    ]
  )
  for (const template of list) {
    const parts = template.build([0, 0])
    const made = boards.instantiate(parts, (key) => template.id + '-' + key)
    const ids = made.map((item) => item.id)
    t.is(new Set(ids).size, ids.length, `${template.id}: ids apart`)
    t.ok(
      ids.every((id) => /^[A-Za-z0-9_-]{1,40}$/.test(id)),
      `${template.id}: ids the worker takes`
    )
    t.ok(
      made.every((item) => JSON.stringify(item.data).length < 16 * 1024),
      `${template.id}: elements in size`
    )
    for (const item of made) {
      for (const end of [item.data.start, item.data.end]) {
        if (end?.id) t.ok(ids.includes(end.id), `${template.id}: a line's end is on the board`)
      }
    }
    t.alike(
      boards.instantiate(template.build([0, 0]), (key) => template.id + '-' + key),
      made,
      `${template.id}: the same on every device`
    )
  }
  const kanban = list.find((item) => item.id === 'kanban').build([0, 0])
  t.is(kanban.filter((item) => item.data.type === 'lane').length, 4)
  t.ok(
    kanban.some((item) => item.data.done),
    'a Done lane'
  )
  t.ok(
    kanban.some((item) => item.data.limit > 0),
    'a limit of work in progress'
  )
  const scrum = list.find((item) => item.id === 'scrum').build([0, 0])
  t.ok(
    scrum.every((item) => item.data.type !== 'lane' || item.data.points),
    'points per lane'
  )
  const retro = boards.instantiate(
    list.find((item) => item.id === 'retro-wta').build([0, 0]),
    (key) => 'r-' + key
  )
  t.ok(retro.some((item) => item.id === boards.RETRO && item.data.revealed === false))
  t.is(retro.filter((item) => item.data.column).length, 3, 'three columns')
  t.alike(boards.extentOf([]), { w: 0, h: 0 })
  t.ok(boards.extentOf(kanban).w > 1200)
})

test('should lay out a mind map and themes the model made', (t) => {
  const map = {
    center: 'Capy',
    branches: [
      { title: 'Canvas', points: ['Kanban', 'Retro'] },
      { title: 'Calls', points: [] }
    ]
  }
  const parts = boards.mindmapParts(map, [100, 0])
  const made = boards.instantiate(parts, (key) => 'm-' + key)
  const ids = made.map((item) => item.id)
  t.is(made.filter((item) => item.data.type === 'rect').length, 4, 'two branches, two points')
  t.ok(
    made
      .filter((item) => item.data.type === 'line')
      .every((item) => ids.includes(item.data.start.id) && ids.includes(item.data.end.id)),
    'every line joins two of its shapes'
  )
  t.is(made.find((item) => item.id === 'm-center').data.text, 'Capy')
  t.is(boards.mindmapParts({ center: 'x', branches: [] }, [0, 0]).length, 1, 'just the center')

  const { frames, places } = boards.themeLayout(
    [
      { theme: 'Meetings', ids: ['a', 'b', 'c', 'd'] },
      { theme: 'Reviews', ids: ['e'] }
    ],
    [0, 0]
  )
  t.alike(
    frames.map((frame) => frame.data.text),
    ['Meetings', 'Reviews']
  )
  t.ok(frames[0].data.h > frames[1].data.h, 'room for two rows')
  t.is(places.length, 5)
  t.is(new Set(places.map((place) => place.x + ',' + place.y)).size, 5, 'none on another')
  t.ok(places.every((place) => place.y >= boards.FRAME_HEAD))
})

test('should count reactions for whoever signed them, and list comments oldest first', (t) => {
  const react = (key, emoji, target, on = true, by = key) => ({
    id: boards.reactId(key, emoji, target),
    data: { type: 'react', target, emoji, on },
    by
  })
  const list = [
    react(ANA, '👍', 's1'),
    react(BRUNO, '👍', 's1'),
    react(BRUNO, '🎉', 's1'),
    react(ANA, '🎉', 's2', false), // taken back
    react(ANA, '❤️', 's1', true, BRUNO), // named after ana, signed by bruno
    { ...react(ANA, '👀', 's1'), deleted: true },
    { id: 'x', data: { type: 'react', target: 's1', emoji: '💥', on: true }, by: ANA }
  ]
  const ana = boards.reactionsOf(list, ANA)
  t.alike(ana.get('s1'), [
    { emoji: '👍', count: 2, mine: true },
    { emoji: '🎉', count: 1, mine: false }
  ])
  t.is(ana.get('s2'), undefined)
  t.is(boards.REACTIONS.length, 6)

  const comment = (id, on, text, made, by = ANA) => ({
    id,
    data: { type: 'comment', on, text, made },
    by,
    at: 1
  })
  const comments = boards.commentsOf([
    comment('c2', 's1', 'Agreed', 20, BRUNO),
    comment('c1', 's1', 'Why?', 10),
    comment('c3', 's1', '   ', 5),
    { ...comment('c4', 's1', 'gone', 1), deleted: true },
    comment('c5', 7, 'no target', 1),
    comment('c6', 's1', 'same time', 20),
    { id: 'c7', data: { type: 'comment', on: 's2', text: 'no time' }, by: ANA, at: 3 }
  ])
  t.alike(
    comments.get('s1').map((item) => item.id),
    ['c1', 'c2', 'c6']
  )
  t.is(comments.get('s2')[0].at, 3, 'when it was kept, with no time of its own')
})
