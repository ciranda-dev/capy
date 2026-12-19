// What one person sees of a presentation, as plain data. The presenter's page is `shared` (from the worker's
// view); a person looks at `page`, the shared one while they follow it ("follow me") and anything else once they
// look ahead or back. The presenter always sees the page they present.
export const LOOK_AHEAD = 2 // pages asked for in advance, beyond the one on screen
export const KEEP = 40 // pages a device keeps as pictures

export function begin(view) {
  return {
    deck: view.deck,
    pages: view.pages,
    shared: view.page,
    mine: view.mine,
    page: view.page,
    following: true
  }
}

// The worker's view changed: the same presentation moved, or a new one
export function sync(state, view) {
  if (!state || state.deck !== view.deck) return begin(view)
  const next = { ...state, pages: view.pages, shared: view.page, mine: view.mine }
  if (next.mine || next.following) next.page = view.page
  else if (next.page === view.page) next.following = true
  next.page = clamp(next.page, next.pages)
  return next
}

// A step back or forward (-1, +1) or a jump to a page. For the presenter this is the shared page
// and `go` says so; for anyone else it only moves what they look at
export function turn(state, page) {
  const to = clamp(page, state.pages)
  if (state.mine) {
    return { state: { ...state, page: to, shared: to }, go: to === state.shared ? null : to }
  }
  return { state: { ...state, page: to, following: to === state.shared }, go: null }
}

// Back to the presenter's page
export function back(state) {
  return { ...state, page: state.shared, following: true }
}

// The pages to have, the one on screen first: what a person asks the presenter for
export function wanted(state, has) {
  const order = [state.page, state.shared]
  for (let i = 1; i <= LOOK_AHEAD; i++) order.push(state.page + i)
  order.push(state.page - 1)
  const seen = new Set()
  return order.filter((page) => {
    if (page < 1 || page > state.pages || seen.has(page) || has(page)) return false
    seen.add(page)
    return true
  })
}

function clamp(page, pages) {
  return Math.min(Math.max(1, Math.round(page)), pages)
}

// Pictures by page, the least recently used dropped past `limit`; `drop(value)` frees one
export function createCache(limit = KEEP, drop = () => {}) {
  const map = new Map()
  return {
    get(page) {
      const value = map.get(page)
      if (value === undefined) return undefined
      map.delete(page)
      map.set(page, value) // the newest
      return value
    },
    has: (page) => map.has(page),
    set(page, value, keep = []) {
      if (map.has(page)) drop(map.get(page))
      map.delete(page)
      map.set(page, value)
      for (const [old, oldValue] of map) {
        if (map.size <= limit) break
        if (old === page || keep.includes(old)) continue
        map.delete(old)
        drop(oldValue)
      }
    },
    clear() {
      for (const value of map.values()) drop(value)
      map.clear()
    },
    get size() {
      return map.size
    }
  }
}
