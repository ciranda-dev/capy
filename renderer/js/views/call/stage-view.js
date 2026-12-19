// What each person chooses to look at on their own stage, as plain data so it can be
// checked on its own: the zoom of each shared thing they zoomed (a screen, a PDF's page; the
// canvas has its own), the shared thing they put beside the main one ("Side by side"), and the
// one they made full screen. Nothing of it is sent: it is this window's view of the call, and the
// call's end forgets it. A choice stays until its person changes it: a share that starts while
// they chose comes folded with its chip (call/shelf.js) instead of taking their stage, and
// one that ends takes only its own choices with it. An ES module with no imports, so
// test/stage-view.js reads and runs it as it is.

// A zoom, as ui/zoom.js has it: 1 is fitted, (x, y) how far the picture's centre moved
export const FIT = { scale: 1, x: 0, y: 0 }
const zoomed = (zoom) => !!zoom && zoom.scale > 1.001

export function emptyView() {
  return { zoom: {}, beside: null, expanded: null }
}

export function zoomOf(view, id) {
  return view.zoom[id] || FIT
}

// A zoom back at the fit is no choice: it is forgotten
export function setZoom(view, id, next) {
  const zoom = { ...view.zoom }
  if (zoomed(next)) zoom[id] = { scale: next.scale, x: next.x, y: next.y }
  else delete zoom[id]
  return { ...view, zoom }
}

// "Side by side": the shared thing shown beside the main one (the tile you pinned, or the
// canvas), or none. The same press again takes it back to the strip
export function toggleBeside(view, id) {
  return { ...view, beside: view.beside === id ? null : id }
}

// Full screen: the one thing on the stage, the call's bar under it; null leaves it
export function setExpanded(view, id) {
  return { ...view, expanded: id || null }
}

// What is still shared: the choices of what went go with it (started again, it starts at the fit)
export function keepOnly(view, ids) {
  const here = new Set(ids)
  const zoom = {}
  for (const [id, value] of Object.entries(view.zoom)) if (here.has(id)) zoom[id] = value
  return {
    zoom,
    beside: here.has(view.beside) ? view.beside : null,
    expanded: view.expanded === 'canvas' || here.has(view.expanded) ? view.expanded : null
  }
}

// Whether this person chose what they look at: a tile they pinned, two side by side, one full
// screen, or a zoom on what is on their stage. Then something new shared doesn't take it
export function chose(view, { pinnedByYou = false, onStage = [] } = {}) {
  if (pinnedByYou || view.beside || view.expanded) return true
  return onStage.some((id) => zoomed(view.zoom[id]))
}

// The stage's layout from what is there: ids, everything that could be on it; shared, the ids of
// the shared things (a screen, a PDF), the only ones that go beside another or full screen;
// pinned, the tile on the main place; canvas, whether the canvas is open. → { main, beside,
// strip, expanded }: main an id, 'canvas' or null (the grid), beside an id or null, strip the
// ids beside them, expanded whether it is the one full screen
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
  const beside = sharing.has(view.beside) && view.beside !== main ? view.beside : null
  return {
    main,
    beside,
    strip: ids.filter((id) => id !== main && id !== beside),
    expanded: false
  }
}

// The strip beside the main tile (the usual) or under it as a row, whichever gives a
// shared screen's picture the wider box in a stage this size ({ width, height }, its content box);
// the arrangement in use stays unless the other gives over a tenth more, so a window being dragged
// never flaps. Nothing known (no shape, no box): beside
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
  const fit = (w, h) => Math.max(0, Math.min(w, h * ratio)) // the picture's width in a place w×h
  const beside = fit(box.width - strip.width - gap, box.height)
  const below = fit(box.width, box.height - strip.height - gap)
  return under ? beside <= below * 1.1 : below > beside * 1.1
}
