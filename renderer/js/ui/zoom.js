// The maths of zooming and panning a picture in the viewer (ui/viewer.js), with no DOM. A view is {
// scale, x, y }: `scale` 1 is the picture fitted to the window, and (x, y) is how far the picture's
// centre has moved from the centre of its frame, in screen pixels. The picture is drawn with
// `translate(x, y) scale(scale)` around its centre, so a point `u` away from the centre (in the
// fitted picture's pixels) lands at `(x, y) + scale * u`.
//
// `fit` is the fitted picture's size { w, h } and `frame` the box it may show in { w, h }; both
// stay as they are while zooming, since only a transform changes.
//
// It zooms out under fit too, down to MIN, as photo viewers let a picture be made a little smaller
// than it opens; smaller than its frame, it stays in the middle. Going either way it stops at
// exactly fit on the way.

export const FIT = { scale: 1, x: 0, y: 0 }

// The least it zooms: half the fit
export const MIN = 0.5

// How far one + or − goes, and how far an arrow key pans
export const STEP = 1.25
export const PAN = 64

// A little over 1 counts as zoomed (in: it pans, and the arrows move it): floating point leaves
// dust after a zoom out
export const isZoomed = (view) => view.scale > 1.001

// At fit, neither in nor out
export const isFit = (view) => Math.abs(view.scale - 1) <= 0.001

const clamp = (value, low, high) => Math.min(Math.max(value, low), high)

// The most it zooms: 8× the fit, or twice the picture's own pixels when that is more (a photo
// from a camera is a few times its fitted size), and never past 40×
export function maxScale(fit, natural) {
  const ratio = natural && fit.w ? natural.w / fit.w : 1
  return clamp(ratio * 2, 8, 40)
}

// The picture can't leave the frame's edges: wider than the frame it covers it, narrower it
// stays in the middle
export function clampPan(view, fit, frame) {
  const x = Math.max(0, (fit.w * view.scale - frame.w) / 2)
  const y = Math.max(0, (fit.h * view.scale - frame.h) / 2)
  // (`|| 0`: a picture held in the middle is at 0, never -0)
  return { scale: view.scale, x: clamp(view.x, -x, x) || 0, y: clamp(view.y, -y, y) || 0 }
}

// Zoom to `scale` keeping the point under `at` (from the frame's centre, in pixels) where it is,
// as a wheel or a pinch does. One that would cross fit stops there first
export function zoomAt(view, scale, at, fit, frame, max) {
  const crosses = (view.scale - 1) * (scale - 1) < 0
  const next = crosses ? 1 : clamp(scale, MIN, max)
  if (Math.abs(next - 1) <= 0.001) return FIT
  const k = next / view.scale
  return clampPan(
    { scale: next, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k },
    fit,
    frame
  )
}

// A wheel event's zoom factor. A pinch is a wheel with ctrlKey held (Chromium), whose deltas are
// small; a mouse wheel's are 100 a notch, in lines or pages on some systems
export function wheelFactor({ deltaY, deltaMode = 0, ctrlKey = false }) {
  const pixels = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 100 : 1)
  return Math.exp(clamp(-pixels, -120, 120) * (ctrlKey ? 0.01 : 0.002))
}

// + and − on the keyboard: one step in or out, stopping at exactly fit when it crosses it or
// comes near, and never under MIN
export function stepScale(scale, direction) {
  const next = direction > 0 ? scale * STEP : scale / STEP
  if ((scale - 1) * (next - 1) < 0 || Math.abs(next - 1) < 0.05) return 1
  return Math.max(MIN, next)
}

// A double click or tap: fit goes to 100% of the picture's own pixels (twice the fit when that
// is smaller than the fit, as a small profile photo is), anything zoomed in or out goes back to
// fit
export function toggleScale(view, fit, natural, max) {
  if (!isFit(view)) return 1
  const ratio = natural && fit.w ? natural.w / fit.w : 1
  return clamp(Math.max(ratio, 2), 1, max)
}

// "Actual size": the picture's own pixels, one to one with the screen's (CSS) pixels, which is
// what the level calls 100%. A big screenshot shows its real pixels, so small text can be read.
// A picture drawn larger than its own size (a small profile photo is) has no smaller zoom than
// its fit, so its actual size is the fit
export function actualScale(fit, natural, max) {
  const ratio = natural && fit.w ? natural.w / fit.w : 1
  return clamp(Math.max(ratio, 1), 1, max)
}

// An arrow key pans while zoomed: ArrowLeft shows more of what is on the left, so the picture
// moves right (the screen's left and right, in any language)
export function panBy(view, key, fit, frame) {
  const dx = key === 'ArrowLeft' ? PAN : key === 'ArrowRight' ? -PAN : 0
  const dy = key === 'ArrowUp' ? PAN : key === 'ArrowDown' ? -PAN : 0
  return clampPan({ scale: view.scale, x: view.x + dx, y: view.y + dy }, fit, frame)
}

// What the chip says: the share of the picture's own pixels that is on screen
export function percent(view, fit, natural) {
  const ratio = natural && fit.w ? fit.w / natural.w : 1
  return Math.round(view.scale * ratio * 100)
}

export const transform = (view) =>
  `translate(${Math.round(view.x * 100) / 100}px, ${Math.round(view.y * 100) / 100}px) scale(${view.scale})`
