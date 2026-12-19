const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/views/call/pages.js: a big call's stage in pages, and who talks onto the page you
// look at. An ES module with no imports, read and evaluated here as test/adapt.js does

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'pages.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const names = [...SOURCE.matchAll(/^(?:function|const) (\w+)/gm)].map((m) => m[1])
// eslint-disable-next-line no-new-func
const pages = new Function(SOURCE + `\nreturn { ${names.join(', ')} }`)()
const { createPages, perPage, perStrip, SWAP_AFTER, UNMEASURED, LEAST } = pages

const ids = (n) => Array.from({ length: n }, (_, i) => 'person:' + (i + 1))

test('perPage: as many tiles as stay big enough, 4 × 4 at most, 4 at least', (t) => {
  t.is(perPage(null), UNMEASURED, 'before the stage was measured')
  t.is(perPage({ width: 0, height: 300 }), UNMEASURED)
  t.is(perPage({ width: 1100, height: 600 }), 16, 'a big window: 4 × 4')
  t.is(perPage({ width: 700, height: 420 }), 9, 'with the side panel: 3 × 3')
  t.is(perPage({ width: 300, height: 200 }), LEAST, 'a small one still pages by 4')
  t.is(perStrip(700), 3, 'a strip of tiles 168 px tall')
  t.is(perStrip(0), LEAST)
  t.is(perStrip(100), 2, 'two at least')
})

test('arrange: one page while the tiles fit, yours on every page, pages in order', (t) => {
  const p = createPages()
  const few = p.arrange({ ids: ids(3), fixed: ['person:me'], size: 9, now: 0 })
  t.alike(few, { ids: [...ids(3), 'person:me'], page: 0, pages: 1 }, 'everyone, as before')
  t.absent(p.due(new Set(['person:2']), 0), 'nothing to swap on one page')

  const all = ids(20)
  const first = p.arrange({ ids: all, fixed: ['person:me'], size: 9, now: 0 })
  t.is(first.pages, 3, 'twenty and you, eight others a page')
  t.alike(first.ids, [...all.slice(0, 8), 'person:me'])
  p.turn(1)
  t.alike(
    p.arrange({ ids: all, fixed: ['person:me'], size: 9, now: 0 }).ids.slice(0, 8),
    all.slice(8, 16)
  )
  p.turn(5)
  const last = p.arrange({ ids: all, fixed: ['person:me'], size: 9, now: 0 })
  t.is(last.page, 2, 'never past the last page')
  t.alike(last.ids, [...all.slice(16), 'person:me'])
  p.turn(-9)
  t.is(p.page, 0, 'nor before the first')
  const fewer = p.arrange({ ids: all.slice(0, 18), fixed: [], size: 9, now: 0 })
  t.is(fewer.pages, 2, 'someone left: the pages follow')
  const joined = p.arrange({ ids: ['person:new', ...all.slice(0, 18)], fixed: [], size: 9, now: 0 })
  t.is(joined.ids.includes('person:new'), false, 'someone new comes in at the end, nobody moves')
})

test('arrange: someone off the page who talks a moment takes the quietest place on it', (t) => {
  const p = createPages()
  const all = ids(12)
  const at = (now, speaking = []) =>
    p.arrange({ ids: all, fixed: [], size: 4, speaking: new Set(speaking), now })
  t.alike(at(0).ids, all.slice(0, 4))
  // 2 talks on the page; 10, off it, starts to talk
  t.alike(at(100, ['person:2', 'person:10']).ids, all.slice(0, 4), 'not at once')
  t.absent(p.due(new Set(['person:10']), 100 + SWAP_AFTER - 1), 'not before SWAP_AFTER')
  t.ok(p.due(new Set(['person:10']), 100 + SWAP_AFTER), 'then the stage is drawn again')
  const swapped = at(100 + SWAP_AFTER, ['person:2', 'person:10'])
  t.alike(
    swapped.ids,
    ['person:10', 'person:2', 'person:3', 'person:4'],
    'into the place of the one never heard, never someone talking'
  )
  t.alike(at(5000).ids, swapped.ids, 'and stays there')
  // 3 talked, then 4 is the one quiet the longest: 11 takes 4's place
  at(6000, ['person:3'])
  at(7000, ['person:11'])
  t.ok(p.due(new Set(['person:11']), 7000 + SWAP_AFTER))
  t.alike(at(7000 + SWAP_AFTER, ['person:11']).ids, [
    'person:10',
    'person:2',
    'person:3',
    'person:11'
  ])
  t.absent(p.due(new Set(['person:11']), 99999), 'on the page now')
  t.absent(p.due(new Set(['person:gone']), 99999), 'someone not in the call is nobody')
  at(10000, ['person:12'])
  t.absent(p.due(new Set(), 10000 + SWAP_AFTER), 'a talk that stopped is no swap')
  // everyone on the page talking: nobody gives way
  const busy = createPages()
  const four = ids(5)
  const talk = new Set(four)
  busy.arrange({ ids: four, size: 4, speaking: talk, now: 0 })
  t.alike(
    busy.arrange({ ids: four, size: 4, speaking: talk, now: SWAP_AFTER }).ids,
    four.slice(0, 4)
  )
  busy.reset()
  t.is(busy.page, 0)
})
