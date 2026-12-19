// Something brought into view inside the one box that scrolls it, never the window. An element's
// own scrollIntoView() scrolls every box around it that can scroll, one whose overflow is hidden
// and the window's included. This moves the nearest scroller alone, the least it takes for the
// element to show whole (or its top, when it is taller than the scroller), and never past the
// scroller's ends. An ES module with no imports, so test/scroll-within.js reads and runs its
// arithmetic as it is.

export const INSET = 12 // px kept between the element and the scroller's edges

// The scroller's next scrollTop: top and bottom are the element's edges, viewTop and viewBottom
// the part of the scroller it should be in, all in the window's coordinates; max is how far it
// scrolls (scrollHeight - clientHeight)
export function nearestTop({ top, bottom, viewTop, viewBottom, scrollTop, max }) {
  const values = [top, bottom, viewTop, viewBottom, scrollTop, max]
  if (!values.every(Number.isFinite)) return Number.isFinite(scrollTop) ? scrollTop : 0
  let next = scrollTop
  if (top < viewTop) next = scrollTop - (viewTop - top)
  else if (bottom > viewBottom) next = scrollTop + Math.min(bottom - viewBottom, top - viewTop)
  return Math.round(Math.max(0, Math.min(max, next)))
}

// The nearest box around the element that scrolls it up and down (overflow-y auto or scroll), no
// further out than `within`; null when there is none, and then nothing scrolls
export function scrollerOf(element, within = null) {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    if (node === document.body || node === document.documentElement) return null
    const { overflowY } = window.getComputedStyle(node)
    if (overflowY === 'auto' || overflowY === 'scroll') return node
    if (node === within) return null
  }
  return null
}

// Brings `element` into view in its own scroller; false when it has none
export function bringIntoView(element, { within = null, inset = INSET } = {}) {
  const scroller = scrollerOf(element, within)
  if (!scroller) return false
  const box = element.getBoundingClientRect()
  const view = scroller.getBoundingClientRect()
  const top = view.top + scroller.clientTop
  scroller.scrollTop = nearestTop({
    top: box.top,
    bottom: box.bottom,
    viewTop: top + inset,
    viewBottom: top + scroller.clientHeight - inset,
    scrollTop: scroller.scrollTop,
    max: scroller.scrollHeight - scroller.clientHeight
  })
  return true
}
