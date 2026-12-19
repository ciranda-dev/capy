// The pointer on the board: select, move, resize, draw each kind of element, pan, erase, stamp,
// dot votes and a lane's or a column's "+", double-click to type, the wheel to pan and zoom, and a
// piece dropped from the palette. A peer's element or cursor that some step here can't handle ends
// that one event, reported once: the next pointer or key event works as usual
import {
  LINES,
  PROBLEM,
  boundsOf,
  cardHeight,
  defaults,
  hits,
  inside,
  lineEnds,
  newId,
  normalize,
  shapeAt
} from './model.js'
import { containerAt, laneOf } from './boards.js'
import { safely } from '../../../safe.js'
import { clone, moved, resized, round, snapTo, toScreen } from './view.js'

// currentTool() and toolTo(tool) read and pick the tool; snap() whether to snap to the grid;
// panning() whether Space is held; stayPut() keeps the board where you moved it
export function createPointer({
  board,
  root,
  help,
  readOnly,
  view,
  selection,
  rect,
  toWorld,
  zoomAt,
  schedule,
  currentTool,
  toolTo,
  snap,
  panning,
  stampKind,
  boardLocked,
  stayPut,
  onCursor,
  store,
  editor,
  edits,
  cards,
  comments,
  retro,
  follow
}) {
  const { live, ordered, drawn, topZ, change, settle, unsettle, record, batch } = store
  const { editing, start: startEditing, stop: stopEditing, place: placeEditor } = editor
  const { react, vote, addComponent, duplicate } = edits
  const { addCard, addNote, withMembers, afterMove, restack } = cards
  const { open: openComments } = comments
  const { hidden: retroHidden } = retro
  const { sendCursor, looked } = follow
  let drag = null
  let candidate = null // the shape an arrow's end would attach to

  function topAt(point) {
    const list = ordered()
    const all = drawn()
    const tolerance = 6 / view.zoom
    for (let i = list.length - 1; i >= 0; i--) {
      if (hits(list[i].data, point, tolerance, all)) return list[i].id
    }
    return null
  }

  // A peer's element or cursor that some step here can't handle ends that one event, reported

  board.addEventListener('pointerdown', safely(pointerDown))
  function pointerDown(event) {
    if (event.button === 2) return
    const tool = currentTool()
    root.focus({ preventScroll: true })
    help.hidden = true
    const typing = editing()
    if (typing && typing !== PROBLEM) stopEditing()
    const point = toWorld(event.clientX, event.clientY)
    try {
      board.setPointerCapture(event.pointerId) // the drag goes on outside the board
    } catch {} // a pointer that isn't down any more

    // A dot, a lane's "+ Add a card", a column's "+ Note"
    const act = event.target?.closest?.('[data-act], [data-vote], [data-comments], [data-react]')
    if (act && !readOnly && event.button === 0) {
      if (act.dataset.comments) {
        openComments(act.dataset.comments)
        return
      }
      if (act.dataset.react) {
        react(act.dataset.react, act.dataset.emoji)
        return
      }
      if (act.dataset.vote) {
        vote(act.dataset.vote, event.altKey || event.shiftKey)
        return
      }
      const owner = act.closest('[data-id]')?.dataset.id
      if (!boardLocked() && act.dataset.act === 'add-card') return addCard(owner)
      if (!boardLocked() && act.dataset.act === 'add-note') return addNote(owner)
    }
    if (event.button === 1 || panning() || tool === 'hand' || readOnly || boardLocked()) {
      stayPut() // you're looking somewhere: the board stays put
      looked()
      drag = { kind: 'pan', sx: event.clientX, sy: event.clientY, vx: view.x, vy: view.y }
      root.classList.add('is-panning')
      return
    }
    const target = event.target?.closest?.('[data-handle]')
    if (tool === 'select' && target && selection.size === 1) {
      const id = [...selection][0]
      const data = live(id)
      if (LINES.has(data.type)) {
        const all = drawn()
        const [start, end] = lineEnds(data, all)
        const near = (p) =>
          Math.hypot(
            ...[0, 1].map(
              (i) =>
                toScreen(view, p)[i] -
                (event.clientX - rect().left) * (i === 0 ? 1 : 0) -
                (event.clientY - rect().top) * (i === 1 ? 1 : 0)
            )
          )
        const which = near(start) <= near(end) ? 'start' : 'end'
        drag = {
          kind: 'endpoint',
          id,
          which,
          before: clone(data),
          ids: [id],
          other: which === 'start' ? end : start
        }
      } else {
        drag = {
          kind: 'resize',
          id,
          handle: target.dataset.handle,
          before: clone(data),
          start: point,
          ids: [id]
        }
      }
      return
    }

    if (tool === 'select') {
      const hit = topAt(point)
      if (hit) {
        if (event.shiftKey) {
          if (selection.has(hit)) selection.delete(hit)
          else selection.add(hit)
        } else if (!selection.has(hit)) {
          selection.clear()
          selection.add(hit)
        }
        const groupOf = live(hit)?.group
        if (groupOf) {
          for (const { id, data } of ordered()) if (data.group === groupOf) selection.add(id)
        }
        let ids = [...selection]
        if (event.altKey) ids = duplicate(null, 0) // ⌥-drag moves a copy
        ids = withMembers(ids)
        const before = new Map(ids.map((id) => [id, clone(live(id))]))
        drag = { kind: 'move', start: point, before, ids, moved: false }
      } else {
        if (!event.shiftKey) selection.clear()
        drag = { kind: 'marquee', start: point, now: point, base: new Set(selection) }
      }
      schedule()
      return
    }

    if (tool === 'laser') {
      sendCursor(point, true)
      return
    }
    if (tool === 'stamp') {
      const id = newId()
      const at = snap() ? [snapTo(point[0]), snapTo(point[1])] : point
      const data = defaults('stamp', {
        x: Math.round(at[0] - 28),
        y: Math.round(at[1] - 28),
        z: topZ() + 1,
        kind: stampKind()
      })
      batch((set) => set(id, data))
      return
    }
    if (tool === 'eraser') {
      drag = { kind: 'erase', removed: new Map(), ids: [] }
      erase(point)
      return
    }

    const id = newId()
    const z = topZ() + 1
    if (tool === 'pen') {
      const data = defaults('pen', { points: [round(point)], stroke: 'ink', z })
      change(id, data)
      drag = { kind: 'pen', id, ids: [id] }
      return
    }
    if (snap() && !LINES.has(tool)) point[0] = snapTo(point[0])
    if (snap() && !LINES.has(tool)) point[1] = snapTo(point[1])
    if (LINES.has(tool)) {
      const startShape = shapeAt(point, ordered(), 4 / view.zoom)
      const data = defaults(tool, {
        points: [round(point), round(point)],
        start: startShape ? { id: startShape } : null,
        z
      })
      change(id, data)
      drag = { kind: 'line', id, ids: [id], start: point }
      return
    }
    const data = defaults(tool, { x: round(point)[0], y: round(point)[1], z })
    if (tool !== 'text') {
      data.w = 0
      data.h = 0
    }
    change(id, data, { local: tool === 'sticky' && retroHidden() })
    drag = { kind: 'create', id, ids: [id], start: point, type: tool }
  }

  board.addEventListener('pointermove', safely(pointerMove))
  function pointerMove(event) {
    const point = toWorld(event.clientX, event.clientY)
    sendCursor(point)
    if (!drag) {
      hover(point)
      return
    }
    if (drag.kind === 'pan') {
      Object.assign(view, {
        x: drag.vx + event.clientX - drag.sx,
        y: drag.vy + event.clientY - drag.sy
      })
      schedule()
      return
    }
    if (drag.kind === 'move') {
      let dx = point[0] - drag.start[0]
      let dy = point[1] - drag.start[1]
      if (!drag.moved && Math.hypot(dx, dy) * view.zoom < 3) return
      const lead =
        snap() && [...drag.before.values()].find((data) => data && Number.isFinite(data.x))
      if (lead) {
        dx = snapTo(lead.x + dx) - lead.x
        dy = snapTo(lead.y + dy) - lead.y
      }
      drag.moved = true
      const all = drawn()
      for (const [id, before] of drag.before) {
        if (!before) continue
        change(id, moved(before, dx, dy, all, drag.before))
      }
      return
    }
    if (drag.kind === 'resize') {
      const at = snap() ? [snapTo(point[0]), snapTo(point[1])] : point
      change(drag.id, resized(drag.before, drag.handle, at, event.shiftKey))
      return
    }
    if (drag.kind === 'endpoint') {
      const data = live(drag.id)
      const shape = shapeAt(point, ordered(), 4 / view.zoom, drag.id)
      candidate = shape
      const points = [...(data.points || [])]
      const end = drag.which === 'end'
      const next = { ...data }
      if (end) {
        next.points = [points[0] || drag.other, round(point)]
        next.end = shape ? { id: shape } : null
      } else {
        next.points = [round(point), points[1] || drag.other]
        next.start = shape ? { id: shape } : null
      }
      change(drag.id, next)
      return
    }
    if (drag.kind === 'marquee') {
      drag.now = point
      const box = boundsOf({
        type: 'rect',
        x: drag.start[0],
        y: drag.start[1],
        w: point[0] - drag.start[0],
        h: point[1] - drag.start[1]
      })
      selection.clear()
      for (const id of drag.base) selection.add(id)
      const all = drawn()
      for (const { id, data } of ordered()) if (inside(data, box, all)) selection.add(id)
      schedule()
      return
    }
    if (drag.kind === 'erase') {
      erase(point)
      return
    }
    if (drag.kind === 'pen') {
      const data = live(drag.id)
      const last = data.points[data.points.length - 1]
      if (Math.hypot(point[0] - last[0], point[1] - last[1]) * view.zoom < 2.5) return
      if (data.points.length >= 1500) return
      change(drag.id, { ...data, points: [...data.points, round(point)] })
      return
    }
    if (drag.kind === 'line') {
      const data = live(drag.id)
      const shape = shapeAt(point, ordered(), 4 / view.zoom, drag.id)
      candidate = shape && shape !== data.start?.id ? shape : null
      change(drag.id, {
        ...data,
        points: [data.points[0], round(point)],
        end: candidate ? { id: candidate } : null
      })
      return
    }
    if (drag.kind === 'create') {
      const data = live(drag.id)
      if (drag.type === 'text') return
      const at = snap() ? [snapTo(point[0]), snapTo(point[1])] : point
      let w = at[0] - drag.start[0]
      let h = at[1] - drag.start[1]
      if (event.shiftKey) {
        const side = Math.max(Math.abs(w), Math.abs(h))
        w = Math.sign(w || 1) * side
        h = Math.sign(h || 1) * side
      }
      change(drag.id, { ...data, w: Math.round(w), h: Math.round(h) })
    }
  }

  board.addEventListener('pointerup', safely(finishDrag))
  board.addEventListener('pointercancel', safely(finishDrag))
  board.addEventListener(
    'pointerleave',
    safely(() => {
      if (!drag) onCursor(null)
    })
  )

  function finishDrag(event) {
    const current = drag
    drag = null
    candidate = null
    root.classList.remove('is-panning')
    if (!current) return
    if (board.hasPointerCapture?.(event.pointerId)) board.releasePointerCapture(event.pointerId)
    const point = toWorld(event.clientX, event.clientY)

    if (current.kind === 'move') {
      if (!current.moved) {
        // a click on something already among several picks just it
        const hit = topAt(point)
        if (hit && !event.shiftKey && selection.size > 1) {
          selection.clear()
          selection.add(hit)
        }
        if (current.before.size && [...current.before.keys()].some((id) => !live(id))) record([])
        schedule()
        return
      }
      record([...current.before].map(([id, before]) => ({ id, before, after: clone(live(id)) })))
      settle(current.ids)
      afterMove(current.before)
    } else if (current.kind === 'resize' || current.kind === 'endpoint') {
      record([{ id: current.id, before: current.before, after: clone(live(current.id)) }])
      settle([current.id])
    } else if (current.kind === 'erase') {
      record([...current.removed].map(([id, before]) => ({ id, before, after: null })))
      settle([...current.removed.keys()])
    } else if (current.kind === 'pen') {
      record([{ id: current.id, before: null, after: clone(live(current.id)) }])
      settle([current.id])
      return
    } else if (current.kind === 'line') {
      const data = live(current.id)
      const [a, b] = data.points
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) * view.zoom < 8 && !data.end) {
        change(current.id, null) // a click, not an arrow
        unsettle(current.id)
      } else {
        record([{ id: current.id, before: null, after: clone(data) }])
        settle([current.id])
        selection.clear()
        selection.add(current.id)
      }
      toolTo('select')
    } else if (current.kind === 'create') {
      let data = live(current.id)
      const tiny = Math.abs(data.w) * view.zoom < 6 && Math.abs(data.h) * view.zoom < 6
      if (tiny && current.type !== 'text') {
        const full = defaults(current.type)
        data = { ...data, x: data.x - full.w / 2, y: data.y - full.h / 2, w: full.w, h: full.h }
      }
      data = normalize(data)
      if (data.type === 'card') data.h = cardHeight(data)
      change(current.id, data)
      record([{ id: current.id, before: null, after: clone(data) }])
      settle([current.id])
      selection.clear()
      selection.add(current.id)
      toolTo('select')
      if (data.type === 'card') {
        const lane = laneOf(data, ordered())
        if (lane) batch((set) => restack([lane.id], set))
      }
      if (['text', 'sticky', 'card', 'frame'].includes(current.type)) startEditing(current.id)
    }
    schedule()
  }

  function erase(point) {
    const hit = topAt(point)
    if (!hit || drag.removed.has(hit)) return
    drag.removed.set(hit, clone(live(hit)))
    change(hit, null)
  }

  // The pointer over a shape while drawing an arrow shows where it would attach
  function hover(point) {
    const tool = currentTool()
    const next = LINES.has(tool) ? shapeAt(point, ordered(), 4 / view.zoom) : null
    if (next !== candidate) {
      candidate = next
      schedule()
    }
  }

  board.addEventListener('dblclick', safely(doubleClick))
  function doubleClick(event) {
    if (readOnly || boardLocked()) return
    const point = toWorld(event.clientX, event.clientY)
    const hit = topAt(point)
    if (hit && live(hit)?.type !== 'pen') {
      if (!live(hit).locked) startEditing(hit)
      return
    }
    const holder = containerAt(point, ordered())
    if (!hit && holder?.data.type === 'lane') return addCard(holder.id)
    if (!hit && holder?.data.column) return addNote(holder.id)
    if (!hit) {
      const id = newId()
      const data = defaults('text', {
        x: Math.round(point[0]),
        y: Math.round(point[1] - 16),
        z: topZ() + 1
      })
      change(id, data)
      record([{ id, before: null, after: clone(data) }])
      startEditing(id)
    }
  }

  board.addEventListener('wheel', safely(wheel), { passive: false })
  function wheel(event) {
    event.preventDefault()
    stayPut()
    looked()
    const box = rect()
    if (event.ctrlKey || event.metaKey) {
      zoomAt(view.zoom * Math.exp(-event.deltaY * 0.01), [
        event.clientX - box.left,
        event.clientY - box.top
      ])
    } else {
      Object.assign(view, { x: view.x - event.deltaX, y: view.y - event.deltaY })
      schedule()
    }
    if (editing()) placeEditor()
  }

  board.addEventListener('dragover', (event) => {
    if (event.dataTransfer.types.includes('application/x-capy-piece')) event.preventDefault()
  })
  board.addEventListener(
    'drop',
    safely((event) => {
      const kind = event.dataTransfer.getData('application/x-capy-piece')
      if (!kind) return
      event.preventDefault()
      addComponent(kind, toWorld(event.clientX, event.clientY))
    })
  )

  return { dragging: () => drag, candidate: () => candidate }
}
