export const FIT = { scale: 1, x: 0, y: 0 }

export const MIN = 0.5

export const STEP = 1.25
export const PAN = 64

export const isZoomed = (view) => view.scale > 1.001

export const isFit = (view) => Math.abs(view.scale - 1) <= 0.001

const clamp = (value, low, high) => Math.min(Math.max(value, low), high)

export function maxScale(fit, natural) {
  const ratio = natural && fit.w ? natural.w / fit.w : 1
  return clamp(ratio * 2, 8, 40)
}

export function clampPan(view, fit, frame) {
  const x = Math.max(0, (fit.w * view.scale - frame.w) / 2)
  const y = Math.max(0, (fit.h * view.scale - frame.h) / 2)
  // `|| 0` turns -0 into 0
  return { scale: view.scale, x: clamp(view.x, -x, x) || 0, y: clamp(view.y, -y, y) || 0 }
}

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

export function wheelFactor({ deltaY, deltaMode = 0, ctrlKey = false }) {
  const pixels = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 100 : 1)
  return Math.exp(clamp(-pixels, -120, 120) * (ctrlKey ? 0.01 : 0.002))
}

export function stepScale(scale, direction) {
  const next = direction > 0 ? scale * STEP : scale / STEP
  if ((scale - 1) * (next - 1) < 0 || Math.abs(next - 1) < 0.05) return 1
  return Math.max(MIN, next)
}

export function toggleScale(view, fit, natural, max) {
  if (!isFit(view)) return 1
  const ratio = natural && fit.w ? natural.w / fit.w : 1
  return clamp(Math.max(ratio, 2), 1, max)
}

export function actualScale(fit, natural, max) {
  const ratio = natural && fit.w ? natural.w / fit.w : 1
  return clamp(Math.max(ratio, 1), 1, max)
}

export function panBy(view, key, fit, frame) {
  const dx = key === 'ArrowLeft' ? PAN : key === 'ArrowRight' ? -PAN : 0
  const dy = key === 'ArrowUp' ? PAN : key === 'ArrowDown' ? -PAN : 0
  return clampPan({ scale: view.scale, x: view.x + dx, y: view.y + dy }, fit, frame)
}

export function percent(view, fit, natural) {
  const ratio = natural && fit.w ? fit.w / natural.w : 1
  return Math.round(view.scale * ratio * 100)
}

export const transform = (view) =>
  `translate(${Math.round(view.x * 100) / 100}px, ${Math.round(view.y * 100) / 100}px) scale(${view.scale})`
