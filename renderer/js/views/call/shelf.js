// What someone else puts on your stage, and what you fold into the call's header, as plain
// data so it can be checked on its own. A guest is another person's shared screen or presented PDF:
// it takes the stage once, and Minimize folds it into a chip in the header (call.js draws it),
// where it stays through page turns, resizes and restarts until you bring it back. Something new
// from someone else opens once; the same thing started again by the same person stays folded, the
// chip's dot saying so; and folding the same person a second time in a call keeps everything of
// theirs folded for the rest of it ("Keep Ana's shares minimized for this call"), which the chip's
// menu also sets or clears by hand, and a hand's choice is never overridden by the rule. With a
// tile you pinned yourself nothing of anyone's takes the stage: it arrives folded, and that is no
// strike. All of it is this window's view of the call: nothing is sent, and the call's end forgets
// it.
export const STRIKES = 2 // times one person's guest is folded before theirs stay folded

// A guest as call.js lists them: { id ('screen:<key>' or 'deck:<id>'), kind ('screen' or 'deck'),
// by (the presenter's key), sig (what it is: 'screen', or a PDF's name and pages, so the same file
// presented again is the same thing), page and pages (a PDF's, or null) }. The state keeps each one
// with seq (the order they came in), minimized and fresh (something new happened while folded)
export function emptyShelf() {
  return { guests: [], strikes: {}, kept: {}, chosen: {}, folded: {}, seq: 0 }
}

// The guests now against the ones before: { state, opened, arrived, left }. opened: the ids that
// take the stage; arrived: the ones that come folded, { id, by, kind, why }, why 'kept' (that
// person's shares stay folded), 'same' (what you had folded, started again) or 'pinned' (you
// pinned a tile); left: the ones that went, { id, by, kind, minimized }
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
  // What went first, so the same thing stopped and started again in one change is known as such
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
      // A page turned while it is folded is news: the chip's number and its dot, nothing else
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

// Minimize: the guest folds into the header and its person gets a strike; the second one keeps
// theirs folded for the call (auto: true, said once with an Undo), unless a hand chose already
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

// Show: back on the stage, the news seen
export function showGuest(state, id) {
  const guest = guestOf(state, id)
  if (!guest || !guest.minimized) return state
  return { ...state, guests: set(state.guests, id, { minimized: false, fresh: false }) }
}

// The chip was looked at (hovered, or its Show focused): its dot goes
export function seeGuest(state, id) {
  const guest = guestOf(state, id)
  if (!guest || !guest.fresh) return state
  return { ...state, guests: set(state.guests, id, { fresh: false }) }
}

// "Keep {name}'s shares minimized for this call", set or cleared by hand (the menu's box, Undo)
export function keepFolded(state, by, on) {
  const kept = { ...state.kept }
  if (on) kept[by] = true
  else delete kept[by]
  return { ...state, kept, chosen: { ...state.chosen, [by]: true } }
}

export function guestOf(state, id) {
  return state.guests.find((guest) => guest.id === id) || null
}

// The newest guest, folded or not: what Cmd/Ctrl+Shift+M folds or brings back
export function latestGuest(state) {
  let latest = null
  for (const guest of state.guests) if (!latest || guest.seq > latest.seq) latest = guest
  return latest
}

// The folded guests, oldest first: the header's chips
export function foldedGuests(state) {
  return state.guests.filter((guest) => guest.minimized).sort((a, b) => a.seq - b.seq)
}

function set(guests, id, change) {
  return guests.map((guest) => (guest.id === id ? { ...guest, ...change } : guest))
}

function without(list, value) {
  return (list || []).filter((item) => item !== value)
}
