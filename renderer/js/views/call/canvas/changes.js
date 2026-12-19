// The board's elements and the changes to them. A change made here goes out live (onOps, about 30
// times a second) and is kept in the room once the edit is done (onSettle); someone else's is
// merged in, the newest change of an element winning everywhere. Undo and redo are steps of
// several changes
import { META } from './boards.js'
import { PROBLEM, TIMER, cleanAt, cleanElement, cleanId } from './model.js'
import { clone } from './view.js'

const LIVE_EVERY = 33 // ms: live changes go out about 30 times a second
const SETTLE_AFTER = 300 // ms after an edit ends, it's kept in the room

// drafts: the localStorage key a retro's notes wait under on this device; busy(id): an element
// you are dragging or typing in, which no one else's change takes over
export function createChanges({
  me,
  drafts,
  onOps,
  onSettle,
  selection,
  lockedOut,
  busy,
  schedule
}) {
  const elements = new Map() // id -> { data, at, by, deleted, localAt, local }
  const undoStack = []
  const redoStack = []
  const dirtyLive = new Set()
  const dirtySettle = new Set()
  let liveTimer = null
  let settleTimer = null

  function live(id) {
    const element = elements.get(id)
    return element && !element.deleted ? element.data : null
  }

  // Everything drawn on the board, bottom first
  function ordered() {
    const list = []
    for (const [id, element] of elements) {
      if (element.deleted || id === PROBLEM || id === TIMER || META.has(element.data.type)) continue
      list.push({ id, data: element.data })
    }
    return list.sort((a, b) => (a.data.z ?? 0) - (b.data.z ?? 0) || (a.id < b.id ? -1 : 1))
  }

  function drawn() {
    const map = new Map()
    for (const { id, data } of ordered()) map.set(id, data)
    return map
  }

  function topZ() {
    let z = 0
    for (const element of elements.values()) {
      if (!element.deleted) z = Math.max(z, element.data.z ?? 0)
    }
    return z
  }

  function entries() {
    const list = []
    for (const [id, element] of elements) {
      if (!element.deleted) list.push({ id, ...element })
    }
    return list
  }

  // A change made here: data, or null to remove. It goes out live; settle keeps it in the room.
  // A retro's note written before the notes are shown stays `local`: on this device only
  function change(id, data, { local = false } = {}) {
    const current = elements.get(id)
    // A board someone else locked takes nothing of yours (every device's apply
    // refuses it); a retro's note that waits on this device still does
    if (lockedOut() && !current?.local && !(local && !current)) return
    const at = Math.max(Date.now(), (current?.at ?? 0) + 1)
    const keep = !!(current?.local || (local && !current))
    elements.set(id, {
      data: data || current?.data || {},
      at,
      by: me.key,
      deleted: !data,
      localAt: Date.now(),
      local: keep
    })
    if (keep) {
      saveDrafts()
      schedule()
      return
    }
    dirtyLive.add(id)
    if (!liveTimer) liveTimer = setTimeout(flushLive, LIVE_EVERY)
    if (!data) selection.delete(id)
    schedule()
  }

  function settle(ids) {
    for (const id of ids) dirtySettle.add(id)
    clearTimeout(settleTimer)
    settleTimer = setTimeout(flushSettle, SETTLE_AFTER)
  }

  function opOf(id) {
    const element = elements.get(id)
    return {
      id,
      data: element.deleted ? {} : element.data,
      at: element.at,
      deleted: element.deleted
    }
  }

  function flushLive() {
    liveTimer = null
    const ops = [...dirtyLive].filter((id) => elements.has(id) && !elements.get(id).local).map(opOf)
    dirtyLive.clear()
    for (let i = 0; i < ops.length; i += 200) onOps(ops.slice(i, i + 200))
  }

  function flushSettle() {
    settleTimer = null
    const ops = [...dirtySettle]
      .filter((id) => elements.has(id) && !elements.get(id).local)
      .map(opOf)
    dirtySettle.clear()
    for (let i = 0; i < ops.length; i += 200) onSettle(ops.slice(i, i + 200))
  }

  // Several changes as one step of undo: [{ id, before, after }] (null: not there)
  function record(changes) {
    const kept = changes.filter(
      (item) => JSON.stringify(item.before) !== JSON.stringify(item.after)
    )
    if (kept.length === 0) return
    undoStack.push(kept)
    if (undoStack.length > 200) undoStack.shift()
    redoStack.length = 0
  }

  function apply(changes, side) {
    for (const item of changes) change(item.id, item[side])
    settle(changes.map((item) => item.id))
  }

  function undo() {
    const changes = undoStack.pop()
    if (!changes) return
    apply(changes, 'before')
    redoStack.push(changes)
  }

  function redo() {
    const changes = redoStack.pop()
    if (!changes) return
    apply(changes, 'after')
    undoStack.push(changes)
  }

  // Many edits at once, as one step: fn(set) where set(id, data|null)
  function batch(fn) {
    const changes = new Map()
    fn((id, data, opts) => {
      if (!changes.has(id)) changes.set(id, { id, before: clone(live(id)) })
      change(id, data, opts)
      changes.get(id).after = clone(data)
    })
    record([...changes.values()])
    settle([...changes.keys()])
  }

  // A retro's notes that wait here, so a reload keeps them: [{ id, data, deleted }]
  function saveDrafts() {
    if (!drafts) return
    const list = []
    for (const [id, element] of elements) {
      if (element.local && !element.deleted) list.push({ id, data: element.data })
    }
    try {
      if (list.length) window.localStorage.setItem(drafts, JSON.stringify(list))
      else window.localStorage.removeItem(drafts)
    } catch {}
  }

  function loadDrafts() {
    if (!drafts) return
    let list = []
    try {
      list = JSON.parse(window.localStorage.getItem(drafts) || '[]')
    } catch {}
    for (const item of Array.isArray(list) ? list : []) {
      if (!item || !cleanId(item.id) || elements.has(item.id)) continue
      const data = cleanElement(item.data, item.id) // what this device kept, read back as it is
      if (!data) continue
      elements.set(item.id, {
        data,
        at: Date.now(),
        by: me.key,
        deleted: false,
        localAt: Date.now(),
        local: true
      })
    }
  }

  // Someone else's change, or the room's: the newest one of an element wins
  function merge(id, data, at, by, deleted) {
    // What a peer sends is data, not a promise: an element that isn't an object with a type (or
    // has no id) would throw in every paint and every hit test after it, so it never gets in
    // (cleanElement: a known type, finite numbers, text and lists of a sane size)
    id = cleanId(id)
    if (!id) return false
    deleted = !!deleted
    at = cleanAt(at)
    if (!deleted) data = cleanElement(data, id)
    if (!deleted && !data) return false
    const current = elements.get(id)
    if (current?.local) return false // yours, still hidden: it goes out when the notes show
    if (current && (current.at > at || (current.at === at && current.by >= by))) return false
    if (busy(id)) return false // yours is coming
    elements.set(id, {
      data: deleted ? current?.data || {} : data,
      at,
      by,
      deleted,
      localAt: Date.now()
    })
    if (deleted) selection.delete(id)
    return true
  }

  // A retro's notes, once they show: yours go out like any change. Whether any did
  function publish() {
    let published = false
    for (const [id, element] of elements) {
      if (!element.local) continue
      element.local = false
      if (element.deleted) continue
      element.at = Math.max(Date.now(), element.at + 1)
      dirtyLive.add(id)
      dirtySettle.add(id)
      published = true
    }
    if (published) {
      saveDrafts()
      flushLive()
      flushSettle()
    }
    return published
  }

  // A line that was only a click: nothing of it is kept
  function unsettle(id) {
    dirtySettle.delete(id)
  }

  function close() {
    clearTimeout(liveTimer)
    flushSettle()
  }

  return {
    elements,
    live,
    ordered,
    drawn,
    topZ,
    entries,
    change,
    settle,
    record,
    batch,
    undo,
    redo,
    merge,
    loadDrafts,
    publish,
    unsettle,
    close
  }
}
