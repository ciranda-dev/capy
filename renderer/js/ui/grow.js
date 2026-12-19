// A textarea that grows with what it holds, up to a height: the room's composer and a thread's. Its height is read from the
// field itself, so only while the field is on screen. Off screen it has no layout and its scrollHeight reads 0, and the 0px
// written then left the field 18px high (its padding alone, the box being border-box) with the text cut in half until a key was typed.
// Off screen it keeps its one row instead, and `watch` measures it again as it comes on screen, whenever its width changes
// and once a font has loaded.
import { safely } from '../safe.js'

// Sets the field's height for its text, up to `max`. Returns the text's height (its padding in),
// or 0 while the field isn't on screen, where it keeps its one row
export function fit(input, max) {
  input.style.height = 'auto'
  const height = input.scrollHeight
  if (!(height > 0)) {
    input.style.height = '' // the one row the textarea's rows="1" and the CSS draw
    return 0
  }
  input.style.height = Math.min(height, max) + 'px'
  return height
}

// Runs `again`, in the next frame, each time `box` (what holds the field) gets another width: as it
// comes on screen, and as the window or a panel beside it changes size; and once a font has
// loaded. In the next frame, not in the observer's own turn, where a height set would resize what
// it watches (Chromium's "ResizeObserver loop" error, which the window's error log would keep).
// Returns what stops it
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
            if (next > 0) soon() // off screen (0) there is nothing to measure yet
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
