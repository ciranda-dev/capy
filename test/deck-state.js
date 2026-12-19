const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/views/call/deck-state.js: what a person sees of a presentation, read and evaluated
// here as test/capy.js does, since the renderer's modules are ES modules
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'deck-state.js')
const source = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const lib = new Function(
  source + '\nreturn { LOOK_AHEAD, KEEP, begin, sync, turn, back, wanted, createCache }'
)()
const { LOOK_AHEAD, KEEP, begin, sync, turn, back, wanted, createCache } = lib

const view = (extra = {}) => ({
  deck: 'd1',
  by: 'k',
  name: 'a.pdf',
  pages: 10,
  page: 1,
  mine: false,
  ...extra
})

test('should begin on the presenter’s page, following', (t) => {
  t.alike(begin(view({ page: 4 })), {
    deck: 'd1',
    pages: 10,
    shared: 4,
    mine: false,
    page: 4,
    following: true
  })
})

test('should follow the presenter until it looks elsewhere, and again when it meets them', (t) => {
  let state = begin(view())
  state = sync(state, view({ page: 2 }))
  t.is(state.page, 2, 'the presenter turned: so does a follower')

  const ahead = turn(state, 5)
  state = ahead.state
  t.alike([state.page, state.shared, state.following, ahead.go], [5, 2, false, null])
  state = sync(state, view({ page: 3 }))
  t.alike([state.page, state.shared, state.following], [5, 3, false], 'looking ahead stays put')
  state = sync(state, view({ page: 5 }))
  t.alike([state.page, state.following], [5, true], 'the presenter caught up: follows again')

  state = turn(state, 6).state
  state = back(state)
  t.alike([state.page, state.following], [5, true], 'Back goes to their page')

  state = sync(state, view({ deck: 'd2', page: 1, pages: 3 }))
  t.alike([state.deck, state.page, state.pages], ['d2', 1, 3], 'a new presentation starts over')
  state = turn(state, 99).state
  t.is(state.page, 3, 'a page past the end is the last one')
  state = turn(state, -4).state
  t.is(state.page, 1, 'and before the start the first')
  state = sync(state, view({ deck: 'd2', pages: 2, page: 2 }))
  t.is(state.pages, 2)
  state = turn(state, 2).state
  state = sync({ ...state, following: false, page: 9 }, view({ deck: 'd2', pages: 2, page: 1 }))
  t.is(state.page, 2, 'a page past a shorter document is clamped')
})

test('should move the shared page for the presenter, and only theirs', (t) => {
  let state = begin(view({ mine: true }))
  const step = turn(state, state.page + 1)
  t.is(step.go, 2, 'the presenter turns the page for everyone')
  state = step.state
  t.alike([state.page, state.shared], [2, 2])
  t.is(turn(state, 2).go, null, 'the same page says nothing')
  state = sync(state, view({ mine: true, page: 7 }))
  t.is(state.page, 7, 'the presenter always sees the page they present')
})

test('should say which pages to ask the presenter for, the one on screen first', (t) => {
  const state = { ...begin(view()), page: 5, shared: 3, following: false }
  t.alike(
    wanted(state, () => false),
    [5, 3, 6, 7, 4]
  )
  t.alike(
    wanted(state, (page) => page === 5 || page === 6),
    [3, 7, 4],
    'not the ones it has'
  )
  t.alike(
    wanted({ ...begin(view({ pages: 2 })), page: 2, shared: 2 }, () => false),
    [2, 1]
  )
  t.is(LOOK_AHEAD, 2)
})

test('should keep a number of page pictures and let go of the oldest', (t) => {
  const dropped = []
  const cache = createCache(3, (value) => dropped.push(value))
  cache.set(1, 'one')
  cache.set(2, 'two')
  cache.set(3, 'three')
  t.is(cache.get(9), undefined)
  t.is(cache.get(1), 'one', 'reading one makes it the newest')
  cache.set(4, 'four')
  t.alike(dropped, ['two'], 'the least recently used goes')
  t.ok(cache.has(1) && !cache.has(2))
  cache.set(5, 'five', [1])
  t.alike(dropped, ['two', 'three'], 'a page that is asked to stay stays')
  cache.set(5, 'five again')
  t.alike(dropped, ['two', 'three', 'five'], 'a page set again frees the picture it had')
  t.is(cache.size, 3)
  cache.set(6, 'six', [1, 4, 5, 6])
  t.is(cache.size, 4, 'nothing else could go: it is not cut below what must stay')
  cache.clear()
  t.is(cache.size, 0)
  t.is(dropped.length, 3 + 4, 'clearing frees what is left')
  t.is(KEEP, 40)
})
