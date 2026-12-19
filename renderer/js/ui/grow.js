import { safely } from '../safe.js'

export function fit(input, max) {
  input.style.height = 'auto'
  const height = input.scrollHeight
  if (!(height > 0)) {
    input.style.height = ''
    return 0
  }
  input.style.height = Math.min(height, max) + 'px'
  return height
}

export function watch(box, again) {
  const run = safely(again)
  let width = null
  let frame = 0
  const soon = () => {
    if (frame) return
    frame = window.requestAnimationFrame(() => {
      frame = 0
      run()
    })
  }
  const Observer = window.ResizeObserver
  const observer =
    typeof Observer === 'function'
      ? new Observer(
          safely((entries) => {
            const next = entries[entries.length - 1]?.contentRect?.width || 0
            if (next === width) return
            width = next
            if (next > 0) soon()
          })
        )
      : null
  observer?.observe(box)
  const fonts = document.fonts
  fonts?.addEventListener?.('loadingdone', soon)
  return () => {
    observer?.disconnect()
    fonts?.removeEventListener?.('loadingdone', soon)
    if (frame) window.cancelAnimationFrame(frame)
    frame = 0
  }
}
