// A list that grows at its end while people talk (the call's live transcript and its
// Messages tab): what becomes of the reader's place when new lines come, as messaging apps do it.
// With "Follow the live transcript" on (the default, Settings → Notes & AI or Follow in the tab's
// head) the list follows the newest line only while the reader is at its bottom; scrolling up
// pauses it, and a chip ("Jump to newest") brings them back and follows again. Off, it never
// scrolls by itself: the new lines go below, counted on a quiet chip that jumps to them. An ES
// module with no imports and no DOM, so test/follow-scroll.js reads and runs it as it is; the
// views measure and scroll.

export const NEAR = 8 // px from the bottom that still counts as at the bottom

// box: { top, height, client }, the scroller's scrollTop, scrollHeight and clientHeight. With no
// box (the list isn't on screen) the reader is where a fresh list puts them: at the bottom
export function atBottom(box, near = NEAR) {
  if (!box) return true
  return box.height - box.top - box.client <= near
}

// New lines came: on, the switch; bottom, whether the reader was at the bottom just before;
// added, how many came; unseen, the ones not seen yet. follow: scroll to the newest; else the
// reader's place stays and the new lines are counted as unseen
export function onLines({ on, bottom, added, unseen = 0 }) {
  if (on && bottom) return { follow: true, unseen: 0 }
  return { follow: false, unseen: unseen + Math.max(0, Math.floor(Number(added) || 0)) }
}

// The reader scrolled: once at the bottom, what came is seen
export function onScroll({ bottom, unseen = 0 }) {
  return bottom ? 0 : unseen
}

// The chip under the list, or null when it has none: 'jump' while following is paused (the
// reader is up in the list), 'new' for the lines that came while it doesn't follow; count, how
// many came that weren't seen
export function chipOf({ on, bottom, unseen = 0 }) {
  if (on && !bottom) return { kind: 'jump', count: unseen }
  if (unseen > 0) return { kind: 'new', count: unseen }
  return null
}

// A room's messages hold where the room opened, as messaging apps do: its newest
// message ('bottom') or its NEW MESSAGES line ('divider'), while what is above takes its size (a
// photo, a link's card, a call's card) and while the list isn't on screen at all (a room opened
// behind the splash at a start, or under Settings or a call, is drawn with no height, where a
// scroll is lost). Only the reader's own scroll lets go of it; one that ends at the bottom holds
// the bottom again. hold is 'bottom', 'divider' or null

// The NEW MESSAGES line sits this far down the list when the room opens
export const DIVIDER_AT = 1 / 3

// The scrollTop that keeps what the list holds in place, or null for nothing to do: box as
// atBottom's, divider the NEW MESSAGES line's top in the list's content (null when not drawn)
export function heldTop(hold, box, divider = null) {
  if (!box || !(box.client > 0)) return null // not on screen: it holds once it shows
  const max = Math.max(0, box.height - box.client)
  if (hold === 'bottom') return max
  if (hold === 'divider' && Number.isFinite(divider)) {
    return Math.min(max, Math.max(0, divider - box.client * DIVIDER_AT))
  }
  return null
}

// The list scrolled. To the scrollTop it set itself (own), the hold stays; the reader's own
// scroll holds the bottom when it ends there, and nothing anywhere else
export function holdAfterScroll(hold, box, own = null) {
  if (box && Number.isFinite(own) && Math.abs(box.top - own) < 1) return hold
  return atBottom(box) ? 'bottom' : null
}
