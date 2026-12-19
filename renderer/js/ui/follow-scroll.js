export const NEAR = 8

export function atBottom(box, near = NEAR) {
  if (!box) return true
  return box.height - box.top - box.client <= near
}

export function onLines({ on, bottom, added, unseen = 0 }) {
  if (on && bottom) return { follow: true, unseen: 0 }
  return { follow: false, unseen: unseen + Math.max(0, Math.floor(Number(added) || 0)) }
}

export function onScroll({ bottom, unseen = 0 }) {
  return bottom ? 0 : unseen
}

export function chipOf({ on, bottom, unseen = 0 }) {
  if (on && !bottom) return { kind: 'jump', count: unseen }
  if (unseen > 0) return { kind: 'new', count: unseen }
  return null
}

export const DIVIDER_AT = 1 / 3

export function heldTop(hold, box, divider = null) {
  if (!box || !(box.client > 0)) return null
  const max = Math.max(0, box.height - box.client)
  if (hold === 'bottom') return max
  if (hold === 'divider' && Number.isFinite(divider)) {
    return Math.min(max, Math.max(0, divider - box.client * DIVIDER_AT))
  }
  return null
}

export function holdAfterScroll(hold, box, own = null) {
  if (box && Number.isFinite(own) && Math.abs(box.top - own) < 1) return hold
  return atBottom(box) ? 'bottom' : null
}
