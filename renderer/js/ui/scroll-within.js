export const INSET = 12

export function nearestTop({ top, bottom, viewTop, viewBottom, scrollTop, max }) {
  const values = [top, bottom, viewTop, viewBottom, scrollTop, max]
  if (!values.every(Number.isFinite)) return Number.isFinite(scrollTop) ? scrollTop : 0
  let next = scrollTop
  if (top < viewTop) next = scrollTop - (viewTop - top)
  else if (bottom > viewBottom) next = scrollTop + Math.min(bottom - viewBottom, top - viewTop)
  return Math.round(Math.max(0, Math.min(max, next)))
}

export function scrollerOf(element, within = null) {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    if (node === document.body || node === document.documentElement) return null
    const { overflowY } = window.getComputedStyle(node)
    if (overflowY === 'auto' || overflowY === 'scroll') return node
    if (node === within) return null
  }
  return null
}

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
