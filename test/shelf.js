const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/views/call/shelf.js: what someone else puts on your stage and what you fold into the
// call's header, read and evaluated here as test/deck-state.js does, since the renderer's modules
// are ES modules
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'shelf.js')
const source = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [
  'STRIKES',
  'emptyShelf',
  'syncShelf',
  'minimizeGuest',
  'showGuest',
  'seeGuest',
  'keepFolded',
  'guestOf',
  'latestGuest',
  'foldedGuests'
]
const lib = new Function(source + `\nreturn { ${NAMES.join(', ')} }`)()
const {
  STRIKES,
  emptyShelf,
  syncShelf,
  minimizeGuest,
  showGuest,
  seeGuest,
  keepFolded,
  guestOf,
  latestGuest,
  foldedGuests
} = lib

const screen = (by) => ({ id: 'screen:' + by, kind: 'screen', by, sig: 'screen' })
const deck = (id, by, page = 1, { name = 'q4.pdf', pages = 12 } = {}) => ({
  id: 'deck:' + id,
  kind: 'deck',
  by,
  sig: 'deck:' + name + ':' + pages,
  page,
  pages
})

test('should open something new from someone else once, on the stage', (t) => {
  const step = syncShelf(emptyShelf(), [screen('ana'), deck('d1', 'rui')])
  t.alike(step.opened, ['screen:ana', 'deck:d1'], 'both take the stage, the last one on top')
  t.alike(step.arrived, [])
  t.alike(step.left, [])
  t.is(foldedGuests(step.state).length, 0)
  t.is(latestGuest(step.state).id, 'deck:d1', 'the newest guest')
  const again = syncShelf(step.state, [screen('ana'), deck('d1', 'rui')])
  t.alike([again.opened, again.arrived, again.left], [[], [], []], 'nothing new: nothing moves')
  t.is(latestGuest(emptyShelf()), null)
})

test('should keep a folded guest folded through page turns, with a dot for the news', (t) => {
  let state = syncShelf(emptyShelf(), [deck('d1', 'ana', 4)]).state
  const folded = minimizeGuest(state, 'deck:d1')
  state = folded.state
  t.is(folded.auto, false, 'one minimize keeps nothing for the call')
  t.alike(
    foldedGuests(state).map((guest) => [guest.id, guest.page, guest.pages, guest.fresh]),
    [['deck:d1', 4, 12, false]],
    'the chip: the page, nothing new yet'
  )

  const turned = syncShelf(state, [deck('d1', 'ana', 5)])
  t.alike([turned.opened, turned.arrived], [[], []], 'a page turned does not reopen it')
  state = turned.state
  t.alike([guestOf(state, 'deck:d1').page, guestOf(state, 'deck:d1').fresh], [5, true], 'the dot')
  state = syncShelf(state, [deck('d1', 'ana', 5)]).state
  t.ok(guestOf(state, 'deck:d1').fresh, 'the same page again keeps the dot until looked at')
  state = seeGuest(state, 'deck:d1')
  t.is(guestOf(state, 'deck:d1').fresh, false, 'hovered: the dot goes')
  t.is(seeGuest(state, 'deck:d1'), state, 'nothing to see: the same state')
  t.is(minimizeGuest(state, 'deck:d1').state, state, 'folding a folded one does nothing')
  t.is(minimizeGuest(state, 'nope').state, state, 'nor an unknown one')

  state = showGuest(state, 'deck:d1')
  t.is(foldedGuests(state).length, 0, 'Show: back on the stage')
  t.is(showGuest(state, 'deck:d1'), state, 'showing a shown one does nothing')
  const shownTurn = syncShelf(state, [deck('d1', 'ana', 6)])
  t.is(guestOf(shownTurn.state, 'deck:d1').fresh, false, 'a page turned on the stage is no news')
})

test('should keep the same thing started again folded, and open a different one once', (t) => {
  let state = syncShelf(emptyShelf(), [screen('ana')]).state
  state = minimizeGuest(state, 'screen:ana').state
  const stopped = syncShelf(state, [])
  t.alike(stopped.left, [{ id: 'screen:ana', by: 'ana', kind: 'screen', minimized: true }])
  state = stopped.state
  t.is(foldedGuests(state).length, 0, 'the chip leaves with the share')

  const restarted = syncShelf(state, [screen('ana')])
  t.alike(restarted.opened, [], 'her share restarted: it does not take the stage')
  t.alike(restarted.arrived, [{ id: 'screen:ana', by: 'ana', kind: 'screen', why: 'same' }])
  state = restarted.state
  t.ok(guestOf(state, 'screen:ana').fresh, 'the chip comes back with the dot')
  t.alike(state.folded, {}, 'and it is no longer remembered as folded')

  // A PDF from the same person is a different thing: it opens once
  const pdf = syncShelf(state, [screen('ana'), deck('d1', 'ana')])
  t.alike(pdf.opened, ['deck:d1'])
  // Someone else opens once too
  const rui = syncShelf(pdf.state, [screen('ana'), deck('d1', 'ana'), screen('rui')])
  t.alike(rui.opened, ['screen:rui'])

  t.ok(minimizeGuest(rui.state, 'deck:d1').auto, 'folding her twice keeps hers folded')

  // The same file presented again (a new deck id) after it was folded once stays folded
  let decks = syncShelf(emptyShelf(), [deck('d1', 'bea', 3)]).state
  decks = minimizeGuest(decks, 'deck:d1').state
  decks = syncShelf(decks, [screen('rui')]).state
  const again = syncShelf(decks, [screen('rui'), deck('d2', 'bea', 1)])
  t.alike(again.arrived, [{ id: 'deck:d2', by: 'bea', kind: 'deck', why: 'same' }])
  t.alike(again.opened, [])
  const other = syncShelf(decks, [deck('d3', 'bea', 1, { name: 'other.pdf' })])
  t.alike(other.opened, ['deck:d3'], 'another file opens')
  t.alike(
    other.left.map((guest) => guest.id),
    ['screen:rui']
  )
})

test('should know a share stopped and started in one change as the same thing', (t) => {
  let state = syncShelf(emptyShelf(), [deck('d1', 'ana')]).state
  state = minimizeGuest(state, 'deck:d1').state
  const swap = syncShelf(state, [deck('d2', 'ana')])
  t.alike(
    swap.left.map((guest) => guest.id),
    ['deck:d1']
  )
  t.alike(swap.arrived, [{ id: 'deck:d2', by: 'ana', kind: 'deck', why: 'same' }])
})

test('should keep a person’s shares folded after the second minimize, said once', (t) => {
  t.is(STRIKES, 2)
  let state = syncShelf(emptyShelf(), [screen('ana')]).state
  let step = minimizeGuest(state, 'screen:ana')
  t.is(step.auto, false)
  state = showGuest(step.state, 'screen:ana')
  step = minimizeGuest(state, 'screen:ana')
  t.is(step.auto, true, 'the second minimize of the same person keeps theirs folded')
  state = step.state
  t.ok(state.kept.ana)

  // From then on theirs arrive folded, a different thing too
  state = syncShelf(state, [screen('ana')]).state
  const pdf = syncShelf(state, [screen('ana'), deck('d1', 'ana')])
  t.alike(pdf.opened, [])
  t.alike(pdf.arrived, [{ id: 'deck:d1', by: 'ana', kind: 'deck', why: 'kept' }])
  t.is(guestOf(pdf.state, 'deck:d1').fresh, false, 'a kept arrival is a chip, no dot')
  // Someone else's still opens once
  const rui = syncShelf(pdf.state, [screen('ana'), deck('d1', 'ana'), screen('rui')])
  t.alike(rui.opened, ['screen:rui'])

  // A third minimize says nothing more
  state = showGuest(rui.state, 'deck:d1')
  t.is(minimizeGuest(state, 'deck:d1').auto, false)
})

test('should leave the rule alone once a hand chose, and forget nothing it was told', (t) => {
  let state = syncShelf(emptyShelf(), [screen('ana')]).state
  state = minimizeGuest(state, 'screen:ana').state
  state = keepFolded(state, 'ana', true)
  t.ok(state.kept.ana, 'set by hand from the menu')
  state = keepFolded(state, 'ana', false)
  t.absent(state.kept.ana, 'and cleared')
  state = showGuest(state, 'screen:ana')
  const second = minimizeGuest(state, 'screen:ana')
  t.is(second.auto, false, 'the hand chose: the second minimize does not turn it on')
  t.absent(second.state.kept.ana)

  // Undo of the rule is a hand's choice too
  let bea = syncShelf(emptyShelf(), [screen('bea')]).state
  bea = minimizeGuest(bea, 'screen:bea').state
  bea = minimizeGuest(showGuest(bea, 'screen:bea'), 'screen:bea').state
  t.ok(bea.kept.bea)
  bea = keepFolded(bea, 'bea', false)
  bea = syncShelf(bea, []).state
  const back = syncShelf(bea, [screen('bea')])
  t.alike(back.arrived, [{ id: 'screen:bea', by: 'bea', kind: 'screen', why: 'same' }])
})

test('should fold what arrives while you pinned a tile, without a strike', (t) => {
  const step = syncShelf(emptyShelf(), [screen('ana')], { pinnedByYou: true })
  t.alike(step.opened, [])
  t.alike(step.arrived, [{ id: 'screen:ana', by: 'ana', kind: 'screen', why: 'pinned' }])
  t.alike(step.state.strikes, {}, 'no strike')
  t.is(guestOf(step.state, 'screen:ana').fresh, false)
  t.is(foldedGuests(step.state)[0].id, 'screen:ana', 'the chip appears straight away')
})

test('should take only well-formed guests, once each, and keep the order they came in', (t) => {
  const step = syncShelf(emptyShelf(), [
    null,
    { id: 7, by: 'x' },
    { id: 'screen:x' },
    screen('ana'),
    screen('ana'),
    deck('d1', 'rui', 'two')
  ])
  t.alike(step.opened, ['screen:ana', 'deck:d1'])
  t.is(guestOf(step.state, 'deck:d1').page, null, 'a page that is not a number is none')
  t.alike(syncShelf(emptyShelf(), 'nothing').opened, [])
  let state = minimizeGuest(step.state, 'deck:d1').state
  state = minimizeGuest(state, 'screen:ana').state
  t.alike(
    foldedGuests(state).map((guest) => guest.id),
    ['screen:ana', 'deck:d1'],
    'the chips in the order the guests came'
  )
})
