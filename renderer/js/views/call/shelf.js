export const STRIKES = 2

export function emptyShelf() {
  return { guests: [], strikes: {}, kept: {}, chosen: {}, folded: {}, seq: 0 }
}

export function syncShelf(state, list, { pinnedByYou = false } = {}) {
  const items = []
  const ids = new Set()
  for (const item of Array.isArray(list) ? list : []) {
    if (!item || typeof item.id !== 'string' || typeof item.by !== 'string' || ids.has(item.id)) {
      continue
    }
    ids.add(item.id)
    items.push(item)
  }
  const before = new Map(state.guests.map((guest) => [guest.id, guest]))
  const folded = { ...state.folded }
  const left = []
  for (const guest of state.guests) {
    if (ids.has(guest.id)) continue
    left.push({ id: guest.id, by: guest.by, kind: guest.kind, minimized: guest.minimized })
    if (guest.minimized) folded[guest.by] = [...without(folded[guest.by], guest.sig), guest.sig]
  }
  const guests = []
  const opened = []
  const arrived = []
  let seq = state.seq
  for (const item of items) {
    const page = Number.isFinite(item.page) ? item.page : null
    const pages = Number.isFinite(item.pages) ? item.pages : null
    const was = before.get(item.id)
    if (was) {
      const moved = was.minimized && page !== was.page
      guests.push({ ...was, page, pages, fresh: was.fresh || moved })
      continue
    }
    seq++
    const same = (folded[item.by] || []).includes(item.sig)
    if (same) {
      folded[item.by] = without(folded[item.by], item.sig)
      if (folded[item.by].length === 0) delete folded[item.by]
    }
    const why = state.kept[item.by] ? 'kept' : same ? 'same' : pinnedByYou ? 'pinned' : null
    guests.push({
      id: item.id,
      kind: item.kind,
      by: item.by,
      sig: item.sig,
      page,
      pages,
      seq,
      minimized: why !== null,
      fresh: why === 'same'
    })
    if (why) arrived.push({ id: item.id, by: item.by, kind: item.kind, why })
    else opened.push(item.id)
  }
  return { state: { ...state, guests, folded, seq }, opened, arrived, left }
}

export function minimizeGuest(state, id) {
  const guest = guestOf(state, id)
  if (!guest || guest.minimized) return { state, auto: false }
  const strikes = { ...state.strikes, [guest.by]: (state.strikes[guest.by] || 0) + 1 }
  const auto = strikes[guest.by] === STRIKES && !state.kept[guest.by] && !state.chosen[guest.by]
  const kept = auto ? { ...state.kept, [guest.by]: true } : state.kept
  return {
    state: {
      ...state,
      strikes,
      kept,
      guests: set(state.guests, id, { minimized: true, fresh: false })
    },
    auto
  }
}

export function showGuest(state, id) {
  const guest = guestOf(state, id)
  if (!guest || !guest.minimized) return state
  return { ...state, guests: set(state.guests, id, { minimized: false, fresh: false }) }
}

export function seeGuest(state, id) {
  const guest = guestOf(state, id)
  if (!guest || !guest.fresh) return state
  return { ...state, guests: set(state.guests, id, { fresh: false }) }
}

export function keepFolded(state, by, on) {
  const kept = { ...state.kept }
  if (on) kept[by] = true
  else delete kept[by]
  return { ...state, kept, chosen: { ...state.chosen, [by]: true } }
}

export function guestOf(state, id) {
  return state.guests.find((guest) => guest.id === id) || null
}

export function latestGuest(state) {
  let latest = null
  for (const guest of state.guests) if (!latest || guest.seq > latest.seq) latest = guest
  return latest
}

export function foldedGuests(state) {
  return state.guests.filter((guest) => guest.minimized).sort((a, b) => a.seq - b.seq)
}

function set(guests, id, change) {
  return guests.map((guest) => (guest.id === id ? { ...guest, ...change } : guest))
}

function without(list, value) {
  return (list || []).filter((item) => item !== value)
}
