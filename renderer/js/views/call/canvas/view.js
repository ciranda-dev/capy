// The board's geometry: where the view is (screen = world * zoom + (x, y)), what fits where, and
// how shapes move and resize. No state of its own
import { LINES, boundsOf, lineEnds } from './model.js'

export const GRID = 24 // world units between the grid's dots, what snapping rounds to
export const MIN_ZOOM = 0.15
export const MAX_ZOOM = 4

export function toScreen(view, [x, y]) {
  return [x * view.zoom + view.x, y * view.zoom + view.y]
}

export function screenBox(view, box) {
  const [x, y] = toScreen(view, [box.x, box.y])
  return { x, y, w: box.w * view.zoom, h: box.h * view.zoom }
}

export function outline(data, all) {
  return LINES.has(data.type)
    ? boundsOf({ type: 'pen', points: lineEnds(data, all) })
    : boundsOf(data)
}

// The view zoomed to `zoom` around a point of the screen, which stays where it is
export function zoomAround(view, zoom, [sx, sy]) {
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
  const wx = (sx - view.x) / view.zoom
  const wy = (sy - view.y) / view.zoom
  Object.assign(view, { zoom: next, x: sx - wx * next, y: sy - wy * next })
}

// Everything in view, not bigger than 100%, in the free area that shows it biggest
export function fitAll(view, list, all, box, areasOf) {
  if (list.length === 0 || box.width === 0) {
    Object.assign(view, { zoom: 1, x: box.width / 2, y: box.height / 2 })
    return
  }
  let area = null
  for (const { data } of list) {
    const own = LINES.has(data.type)
      ? boundsOf({ type: 'pen', points: lineEnds(data, all) })
      : boundsOf(data)
    area = area ? union(area, own) : own
  }
  // at the same size, the roomiest one
  let best = null
  for (const free of areasOf()) {
    const zoom = Math.min(1, free.w / Math.max(area.w, 1), free.h / Math.max(area.h, 1))
    const roomier = best && Math.abs(zoom - best.zoom) < 0.001 && free.w * free.h > best.size
    if (!best || zoom > best.zoom + 0.001 || roomier) best = { zoom, free, size: free.w * free.h }
  }
  const z = Math.max(MIN_ZOOM, best.zoom)
  Object.assign(view, {
    zoom: z,
    x: best.free.x + best.free.w / 2 - (area.x + area.w / 2) * z,
    y: best.free.y + best.free.h / 2 - (area.y + area.h / 2) * z
  })
}

// Shows a part of the board, as big as it fits; false when the board has no size yet
export function showArea(view, box, area, margin = 0) {
  if (!area || box.width === 0) return false
  const zoom = Math.min(
    MAX_ZOOM,
    Math.max(
      MIN_ZOOM,
      Math.min((box.width - margin * 2) / area.w, (box.height - margin * 2) / area.h)
    )
  )
  Object.assign(view, {
    zoom,
    x: box.width / 2 - (area.x + area.w / 2) * zoom,
    y: box.height / 2 - (area.y + area.h / 2) * zoom
  })
  return true
}

// The part of the board you see, in its units
export function inView(view, box) {
  const zoom = view.zoom
  return {
    x: round1(-view.x / zoom),
    y: round1(-view.y / zoom),
    w: Math.max(1, round1(box.width / zoom)),
    h: Math.max(1, round1(box.height / zoom))
  }
}

// How far right everything on the board reaches, and its top
export function reachOf(list) {
  let right = -Infinity
  let top = Infinity
  for (const { data } of list) {
    const own = boundsOf(data)
    right = Math.max(right, own.x + own.w)
    top = Math.min(top, own.y)
  }
  return { right, top }
}

// Where something new goes: to the right of everything on the board, at its top
export function besideAll(list) {
  const { right, top } = reachOf(list)
  return Number.isFinite(right) ? [Math.round(right + 160), Math.round(top)] : [0, 0]
}

// Where the board shows between the panels, in board pixels: beside the problem and the pieces,
// beside the pieces under the problem, or under both
export function openAreas(box, { problem, palette, right, toolbar, retroBar, corner, readOnly }) {
  const at = (node) => {
    if (node.hidden || !node.isConnected) return null
    const r = node.getBoundingClientRect()
    return r.width > 0 ? { right: r.right - box.left, bottom: r.bottom - box.top } : null
  }
  const gap = 24
  const card = at(problem)
  const pieces = at(palette)
  const head = at(right)
  const bar = readOnly ? null : at(toolbar)
  const round = retroBar.hidden ? null : at(retroBar) // the retro's round, over the middle
  const top = Math.max(head ? head.bottom : 0, round ? round.bottom : 0) + gap
  const bottom = bar ? bar.bottom - (toolbar.offsetHeight || 0) - gap : box.height - gap
  const end = box.width - (corner.offsetWidth || 0) - gap * 2
  const options = []
  const beside = Math.max(card?.right ?? 0, pieces?.right ?? 0)
  options.push({ x: beside + gap, y: top })
  if (card && pieces) options.push({ x: pieces.right + gap, y: Math.max(top, card.bottom + gap) })
  if (card || pieces) {
    const under = Math.max(card?.bottom ?? 0, pieces?.bottom ?? 0)
    options.push({ x: gap, y: Math.max(top, under + gap) })
  }
  const areas = options
    .map(({ x, y }) => ({ x, y, w: end - x, h: bottom - y }))
    .filter((free) => free.w > 80 && free.h > 80)
  return areas.length > 0 ? areas : [{ x: 0, y: 0, w: box.width, h: box.height }]
}

export function snapTo(value) {
  return Math.round(value / GRID) * GRID
}

// Moving shapes takes their arrows along; moving an arrow by itself frees its ends
export function moved(before, dx, dy, all, movingSet) {
  if (before.type === 'pen') {
    return { ...before, points: before.points.map(([x, y]) => [round1(x + dx), round1(y + dy)]) }
  }
  if (LINES.has(before.type)) {
    const startMoves = before.start && movingSet.has(before.start.id)
    const endMoves = before.end && movingSet.has(before.end.id)
    const ends = lineEnds(before, all)
    return {
      ...before,
      points: ends.map(([x, y]) => [round1(x + dx), round1(y + dy)]),
      start: startMoves ? before.start : null,
      end: endMoves ? before.end : null
    }
  }
  return { ...before, x: Math.round(before.x + dx), y: Math.round(before.y + dy) }
}

export function resized(before, handle, [px, py], keepRatio) {
  let { x, y, w, h } = boundsOf(before)
  const right = x + w
  const bottom = y + h
  if (handle.includes('w')) x = Math.min(px, right - 8)
  if (handle.includes('e')) w = Math.max(8, px - x)
  if (handle.includes('n')) y = Math.min(py, bottom - 8)
  if (handle.includes('s')) h = Math.max(8, py - y)
  if (handle.includes('w')) w = right - x
  if (handle.includes('n')) h = bottom - y
  if (keepRatio && before.w && before.h) {
    const ratio = before.w / before.h
    if (w / h > ratio) w = h * ratio
    else h = w / ratio
    if (handle.includes('w')) x = right - w
    if (handle.includes('n')) y = bottom - h
  }
  return { ...before, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }
}

export function clone(data) {
  return data ? JSON.parse(JSON.stringify(data)) : null
}

export function round(point) {
  return [round1(point[0]), round1(point[1])]
}

export function round1(value) {
  return Math.round(value * 10) / 10
}

export function union(a, b) {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
