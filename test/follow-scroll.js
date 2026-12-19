const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/ui/follow-scroll.js: what becomes of the reader's place in the call's live transcript
// when new lines come. An ES module with no imports, read and evaluated here as test/zoom.js does
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'ui', 'follow-scroll.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [
  'NEAR',
  'DIVIDER_AT',
  'atBottom',
  'onLines',
  'onScroll',
  'chipOf',
  'heldTop',
  'holdAfterScroll'
]
// eslint-disable-next-line no-new-func
const f = new Function(SOURCE + `\nreturn { ${NAMES.join(', ')} }`)()

test('should know when the reader is at the bottom, within a few pixels', (t) => {
  t.ok(f.atBottom({ top: 600, height: 1000, client: 400 }), 'right at the bottom')
  t.ok(f.atBottom({ top: 595, height: 1000, client: 400 }), 'a few pixels short still counts')
  t.absent(f.atBottom({ top: 300, height: 1000, client: 400 }), 'reading older lines')
  t.ok(f.atBottom({ top: 0, height: 300, client: 400 }), 'a list shorter than its box')
  t.ok(f.atBottom(null), 'not on screen: a fresh list starts at the newest')
})

test('scrolled up, a new line keeps the place; at the bottom, it follows', (t) => {
  // the maintainer's case: scroll up to read, someone speaks, the place stays
  const up = f.onLines({ on: true, bottom: false, added: 1, unseen: 0 })
  t.alike(up, { follow: false, unseen: 1 })
  t.alike(f.onLines({ on: true, bottom: false, added: 2, unseen: up.unseen }), {
    follow: false,
    unseen: 3
  })
  // at the bottom it follows, and nothing is left unseen
  t.alike(f.onLines({ on: true, bottom: true, added: 1, unseen: 0 }), { follow: true, unseen: 0 })
  // off: it never scrolls by itself, at the bottom or not, and counts what came
  t.alike(f.onLines({ on: false, bottom: true, added: 3, unseen: 0 }), { follow: false, unseen: 3 })
  t.is(f.onLines({ on: false, bottom: false, added: -2, unseen: 1 }).unseen, 1, 'nothing taken')
  t.is(f.onLines({ on: false, bottom: false, added: 'x' }).unseen, 0)
})

test('should say what came on a chip, and forget it at the bottom', (t) => {
  t.alike(f.chipOf({ on: true, bottom: false, unseen: 0 }), { kind: 'jump', count: 0 })
  t.alike(f.chipOf({ on: true, bottom: false, unseen: 4 }), { kind: 'jump', count: 4 })
  t.is(f.chipOf({ on: true, bottom: true, unseen: 0 }), null, 'following: no chip')
  t.alike(f.chipOf({ on: false, bottom: false, unseen: 3 }), { kind: 'new', count: 3 })
  t.is(f.chipOf({ on: false, bottom: false, unseen: 0 }), null, 'off, nothing new: no chip')
  t.is(f.onScroll({ bottom: true, unseen: 5 }), 0, 'at the bottom, what came is seen')
  t.is(f.onScroll({ bottom: false, unseen: 5 }), 5)
  t.is(f.NEAR, 8)
})

// a room's messages hold where the room opened, while what is above them takes its size and while
// the list isn't on screen
const box = (top, height = 3000, client = 600) => ({ top, height, client })

test('a room holds its newest message, or its NEW MESSAGES line a third of the way down', (t) => {
  t.is(f.heldTop('bottom', box(0)), 2400, 'the bottom is the most it scrolls')
  // a photo above took its height: the bottom is further, and the hold follows it
  t.is(f.heldTop('bottom', box(2400, 3400)), 2800)
  t.is(f.heldTop('divider', box(0), 1500), 1500 - 600 * f.DIVIDER_AT)
  t.is(f.heldTop('divider', box(0), 100), 0, 'never above the top')
  t.is(f.heldTop('divider', box(0), 2950), 2400, 'nor past the bottom: few unread show whole')
  t.is(f.heldTop('divider', box(0), null), null, 'no line drawn: nothing to hold')
  t.is(f.heldTop(null, box(1000)), null, 'the reader scrolled: nothing is held')
  t.is(f.heldTop('nonsense', box(1000)), null)
})

test('a list drawn while it is not on screen holds once it shows', (t) => {
  // the maintainer's case: the room is drawn behind the splash (no view yet, the main view not
  // displayed), where a scroll is lost; the hold waits for the list to have a height
  t.is(f.heldTop('bottom', box(0, 0, 0)), null)
  t.is(f.heldTop('bottom', null), null)
  t.is(f.heldTop('bottom', box(0, 9000, 700)), 8300, 'shown: at its newest message')
})

test("only the reader's own scroll lets go of the hold", (t) => {
  // the list's own scroll (to the scrollTop it set) keeps what it holds
  t.is(f.holdAfterScroll('bottom', box(2400), 2400), 'bottom')
  t.is(f.holdAfterScroll('divider', box(1300), 1300), 'divider')
  t.is(f.holdAfterScroll('divider', box(1300.4), 1300), 'divider', 'a fraction of a pixel')
  // the reader scrolled up: nothing held, so nothing moves the place they picked
  t.is(f.holdAfterScroll('bottom', box(2000), 2400), null)
  t.is(f.holdAfterScroll('divider', box(1500), 1300), null)
  // and down to the bottom: it holds the bottom again
  t.is(f.holdAfterScroll(null, box(2396), 1300), 'bottom')
  t.is(f.holdAfterScroll('divider', box(2400), null), 'bottom')
  // what shrank made the browser clamp the scroll: still at the bottom
  t.is(f.holdAfterScroll('bottom', box(2200, 2800), 2400), 'bottom')
})
