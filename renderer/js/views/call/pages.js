export const MIN_TILE = 200
export const MAX_SIDE = 4
export const LEAST = 4
export const UNMEASURED = 9
export const SWAP_AFTER = 1500
const RATIO = 1.6

export function perPage(box, gap = 20) {
  if (!box || !(box.width > 0) || !(box.height > 0)) return UNMEASURED
  const fit = (room, side) => Math.floor((room + gap) / (side + gap))
  const columns = Math.min(MAX_SIDE, fit(box.width, MIN_TILE))
  const rows = Math.min(MAX_SIDE, fit(box.height, MIN_TILE / RATIO))
  return Math.max(LEAST, columns * rows)
}

export function perStrip(height, tile = 168, gap = 14) {
  if (!(height > 0)) return LEAST
  return Math.max(2, Math.floor((height + gap) / (tile + gap)))
}

export function createPages() {
  let order = []
  let page = 0
  let shown = new Set()
  let each = Infinity
  const talking = new Map()
  const spoke = new Map()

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
