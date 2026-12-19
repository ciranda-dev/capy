// A big call's stage in pages. The stage shows a page of tiles at a time, as many as stay big enough to see a face, and the window takes video only of the people whose tile is on it (call.js tells the worker, presence.js takeVideo), so what a computer decodes doesn't grow with the call. Tiles keep their places (the order people came in), yours on every page; someone off the page who talks for SWAP_AFTER takes the place of whoever on it has been quiet the longest. Pure, with no imports: the clock is passed in (test/call-pages.js runs it in Node and Bare).

export const MIN_TILE = 200 // px: a tile on a page is at least this wide (16:10)
export const MAX_SIDE = 4 // columns, and rows, of a page at most (call/stage.js columnsFor's four)
export const LEAST = 4 // tiles a page holds whatever the window's size
export const UNMEASURED = 9 // tiles a page holds before the stage was measured
export const SWAP_AFTER = 1500 // ms someone off the page talks before they take a place on it
const RATIO = 1.6

// How many tiles a page of the grid holds in this box ({ width, height }, the stage's content box,
// or null before it was measured)
export function perPage(box, gap = 20) {
  if (!box || !(box.width > 0) || !(box.height > 0)) return UNMEASURED
  const fit = (room, side) => Math.floor((room + gap) / (side + gap))
  const columns = Math.min(MAX_SIDE, fit(box.width, MIN_TILE))
  const rows = Math.min(MAX_SIDE, fit(box.height, MIN_TILE / RATIO))
  return Math.max(LEAST, columns * rows)
}

// How many tiles a page of the strip beside a pinned one holds in a stage this tall
export function perStrip(height, tile = 168, gap = 14) {
  if (!(height > 0)) return LEAST
  return Math.max(2, Math.floor((height + gap) / (tile + gap)))
}

// createPages() → { arrange({ ids, fixed, size, speaking, now }), turn(step), due(speaking, now),
// reset(), page }. arrange() takes the ids the stage holds in their order, the ones every page shows
// too (`fixed`, at its end), how many tiles a page holds and the ids talking now; it returns
// { ids (this page's), page, pages }. due() says whether someone off the page has talked long
// enough to come onto it, so the stage is drawn again
export function createPages() {
  let order = []
  let page = 0
  let shown = new Set() // the page's ids, as last arranged
  let each = Infinity // pageable tiles a page held, as last arranged
  const talking = new Map() // id -> since when they talk, while they do
  const spoke = new Map() // id -> when they last talked

  function hear(speaking, present, now) {
    for (const id of [...talking.keys()]) {
      if (!speaking.has(id) || !present.has(id)) talking.delete(id)
    }
    for (const id of [...spoke.keys()]) if (!present.has(id)) spoke.delete(id)
    for (const id of speaking) {
      if (!present.has(id)) continue
      spoke.set(id, now)
      if (!talking.has(id)) talking.set(id, now)
    }
  }

  return {
    get page() {
      return page
    },
    turn(step) {
      page = Math.max(0, page + step)
    },
    reset() {
      order = []
      page = 0
      shown = new Set()
      each = Infinity
      talking.clear()
      spoke.clear()
    },
    due(speaking, now) {
      for (const id of [...talking.keys()]) if (!speaking.has(id)) talking.delete(id)
      if (order.length <= each) return false
      let swap = false
      for (const id of speaking) {
        if (shown.has(id) || !order.includes(id)) continue
        if (!talking.has(id)) talking.set(id, now)
        else if (now - talking.get(id) >= SWAP_AFTER) swap = true
      }
      return swap
    },
    arrange({ ids, fixed = [], size, speaking = new Set(), now }) {
      const present = new Set(ids)
      order = order.filter((id) => present.has(id))
      const known = new Set(order)
      for (const id of ids) if (!known.has(id)) order.push(id)
      hear(speaking, present, now)
      each = Math.max(1, size - fixed.length)
      const pages = Math.max(1, Math.ceil(order.length / each))
      page = Math.min(page, pages - 1)
      const start = page * each
      const end = Math.min(start + each, order.length)
      if (pages > 1) {
        for (const [id, since] of talking) {
          const at = order.indexOf(id)
          if (now - since < SWAP_AFTER || (at >= start && at < end)) continue
          // the one on the page quiet the longest, one never heard first
          let quiet = -1
          for (let i = start; i < end; i++) {
            if (speaking.has(order[i])) continue
            if (quiet === -1 || (spoke.get(order[i]) ?? -1) < (spoke.get(order[quiet]) ?? -1)) {
              quiet = i
            }
          }
          if (quiet === -1) continue
          order[at] = order[quiet]
          order[quiet] = id
        }
      }
      const onPage = order.slice(start, end)
      shown = new Set(onPage)
      return { ids: [...onPage, ...fixed], page, pages }
    }
  }
}
