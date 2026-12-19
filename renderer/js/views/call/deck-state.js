export const LOOK_AHEAD = 2
export const KEEP = 40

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

export function sync(state, view) {
  if (!state || state.deck !== view.deck) return begin(view)
  const next = { ...state, pages: view.pages, shared: view.page, mine: view.mine }
  if (next.mine || next.following) next.page = view.page
  else if (next.page === view.page) next.following = true
  next.page = clamp(next.page, next.pages)
  return next
}

export function turn(state, page) {
  const to = clamp(page, state.pages)
  if (state.mine) {
    return { state: { ...state, page: to, shared: to }, go: to === state.shared ? null : to }
  }
  return { state: { ...state, page: to, following: to === state.shared }, go: null }
}

export function back(state) {
  return { ...state, page: state.shared, following: true }
}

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

export function createCache(limit = KEEP, drop = () => {}) {
  const map = new Map()
  return {
    get(page) {
      const value = map.get(page)
      if (value === undefined) return undefined
      map.delete(page)
      map.set(page, value)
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
