const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/ui/scroll-within.js: how far the one box that scrolls an element moves to show it
// (the call's side panel, for More → Breakout rooms), never the window. An ES module with no
// imports, read and evaluated here as test/follow-scroll.js does
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'ui', 'scroll-within.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = ['INSET', 'nearestTop', 'scrollerOf', 'bringIntoView']
// eslint-disable-next-line no-new-func
const f = new Function(SOURCE + `\nreturn { ${NAMES.join(', ')} }`)()

// A panel whose visible part runs from 100 to 600 in the window, scrolled to 200 of 1000
const view = { viewTop: 100, viewBottom: 600, scrollTop: 200, max: 1000 }

test('should not move a scroller whose element already shows whole', (t) => {
  t.is(f.nearestTop({ ...view, top: 150, bottom: 550 }), 200)
  t.is(f.nearestTop({ ...view, top: 100, bottom: 600 }), 200, 'edge to edge')
})

test('should move the least it takes to show the element', (t) => {
  // below: its bottom comes up to the view's bottom, and nothing above it goes needlessly
  t.is(f.nearestTop({ ...view, top: 500, bottom: 700 }), 300)
  // above: its top comes down to the view's top
  t.is(f.nearestTop({ ...view, top: 40, bottom: 140 }), 140)
  // taller than the view: its top at the view's top, whichever way it was
  t.is(f.nearestTop({ ...view, top: 400, bottom: 1200 }), 500)
  t.is(f.nearestTop({ ...view, top: -300, bottom: 900 }), 0, 'and never above the start')
})

test('should never scroll past the ends', (t) => {
  t.is(f.nearestTop({ ...view, top: 1500, bottom: 1700 }), 1000, 'the end')
  t.is(f.nearestTop({ ...view, scrollTop: 10, top: -500, bottom: -400 }), 0, 'the start')
  t.is(f.nearestTop({ ...view, max: 0, top: 500, bottom: 700 }), 0, 'a box that does not scroll')
  t.is(f.nearestTop({ ...view, top: 500.4, bottom: 700.4 }), 300, 'in whole pixels')
})

test('should leave the scroller where it is on a measure it cannot use', (t) => {
  t.is(f.nearestTop({ ...view, top: NaN, bottom: 700 }), 200)
  t.is(f.nearestTop({ ...view, top: 500, bottom: undefined }), 200)
  t.is(f.nearestTop({ ...view, scrollTop: NaN, top: 500, bottom: 700 }), 0)
  t.is(f.INSET, 12)
})

test('should never scroll the page, nor past the box it is told to stop at', (t) => {
  const styles = new Map()
  const node = (name, overflowY, parent = null) => {
    const element = { name, parentElement: parent }
    styles.set(element, { overflowY })
    return element
  }
  const html = node('html', 'visible')
  const body = node('body', 'hidden', html)
  const panel = node('panel', 'auto', body)
  const card = node('card', 'visible', node('content', 'hidden', panel))
  const saved = { document: globalThis.document, window: globalThis.window }
  globalThis.document = { body, documentElement: html }
  globalThis.window = { getComputedStyle: (element) => styles.get(element) }
  try {
    t.is(f.scrollerOf(card), panel, 'the nearest box that scrolls, not one that hides')
    t.is(f.scrollerOf(card, card.parentElement), null, 'none inside the box it stops at')
    t.is(f.scrollerOf(node('alone', 'visible', body)), null, 'the page is never one')
    t.is(f.scrollerOf(null), null)
    t.is(f.scrollerOf(node('lost', 'visible')), null, 'off the page')
    t.absent(f.bringIntoView(node('loose', 'visible', body)), 'nothing scrolls')

    // the panel moves alone, from the boxes as the window measures them
    Object.assign(panel, {
      clientTop: 0,
      clientHeight: 500,
      scrollHeight: 1500,
      scrollTop: 200,
      getBoundingClientRect: () => ({ top: 100, bottom: 600 })
    })
    card.getBoundingClientRect = () => ({ top: 500, bottom: 700 })
    t.ok(f.bringIntoView(card))
    t.is(panel.scrollTop, 312, 'its bottom 12 px over the panel’s')
    panel.scrollTop = 200
    t.ok(f.bringIntoView(card, { inset: 0 }))
    t.is(panel.scrollTop, 300, 'with no inset, edge to edge')
  } finally {
    globalThis.document = saved.document
    globalThis.window = saved.window
  }
})
