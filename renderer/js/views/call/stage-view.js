export const FIT = { scale: 1, x: 0, y: 0 }
const zoomed = (zoom) => !!zoom && zoom.scale > 1.001

export function emptyView() {
  return { zoom: {}, beside: null, back: null, expanded: null }
}

export function zoomOf(view, id) {
  return view.zoom[id] || FIT
}

export function setZoom(view, id, next) {
  const zoom = { ...view.zoom }
  if (zoomed(next)) zoom[id] = { scale: next.scale, x: next.x, y: next.y }
  else delete zoom[id]
  return { ...view, zoom }
}

// back: taken back to the strip, so nothing goes beside by itself while it is still shared
export function toggleBeside(view, id, shown) {
  return shown === id ? { ...view, beside: null, back: id } : { ...view, beside: id, back: null }
}

export function setExpanded(view, id) {
  return { ...view, expanded: id || null }
}

export function keepOnly(view, ids) {
  const here = new Set(ids)
  const zoom = {}
  for (const [id, value] of Object.entries(view.zoom)) if (here.has(id)) zoom[id] = value
  return {
    zoom,
    beside: here.has(view.beside) ? view.beside : null,
    back: here.has(view.back) ? view.back : null,
    expanded: view.expanded === 'canvas' || here.has(view.expanded) ? view.expanded : null
  }
}

export function chose(view, { pinnedByYou = false, onStage = [] } = {}) {
  if (pinnedByYou || view.beside || view.expanded) return true
  return onStage.some((id) => zoomed(view.zoom[id]))
}

export function layoutOf(view, { ids = [], shared = [], pinned = null, canvas = false } = {}) {
  const here = new Set(ids)
  const sharing = new Set(shared.filter((id) => here.has(id)))
  if (view.expanded === 'canvas' && canvas) {
    return { main: 'canvas', beside: null, strip: [], expanded: true }
  }
  if (view.expanded && sharing.has(view.expanded)) {
    return { main: view.expanded, beside: null, strip: [], expanded: true }
  }
  const main = canvas ? 'canvas' : here.has(pinned) ? pinned : null
  if (!main) return { main: null, beside: null, strip: [...ids], expanded: false }
  const chosen = sharing.has(view.beside) && view.beside !== main ? view.beside : null
  const other =
    !sharing.has(view.back) && sharing.has(main)
      ? shared.find((id) => sharing.has(id) && id !== main)
      : null
  const beside = chosen || other || null
  return {
    main,
    beside,
    strip: ids.filter((id) => id !== main && id !== beside),
    expanded: false
  }
}

// the arrangement changes only for a tenth more width, so a window being dragged never flaps
export function stripUnder({
  shape = null,
  box = null,
  strip = { width: 220, height: 168 },
  gap = 20,
  under = false
} = {}) {
  if (!shape || !box || !(shape.w > 0 && shape.h > 0) || !(box.width > 0 && box.height > 0)) {
    return false
  }
  const ratio = shape.w / shape.h
  const fit = (w, h) => Math.max(0, Math.min(w, h * ratio))
  const beside = fit(box.width - strip.width - gap, box.height)
  const below = fit(box.width, box.height - strip.height - gap)
  return under ? beside <= below * 1.1 : below > beside * 1.1
}
