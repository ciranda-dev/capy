export const HOLD_MS = 350

export function watchHold(button, { allowed, start, release, cancel }) {
  let press = null
  let swallow = false

  button.addEventListener('click', (event) => {
    if (!swallow) return
    swallow = false
    event.stopImmediatePropagation()
  })
  button.addEventListener('contextmenu', (event) => event.preventDefault())

  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary || !allowed()) return
    end()
    const timer = setTimeout(begin, HOLD_MS)
    press = { id: event.pointerId, timer, held: false, wasHeld: false }
    try {
      button.setPointerCapture(event.pointerId)
    } catch {}
  })
  button.addEventListener('pointerup', (event) => {
    if (!press || event.pointerId !== press.id) return
    if (press.held) release()
    if (press.wasHeld) {
      swallow = true
      setTimeout(() => (swallow = false))
    }
    end()
  })
  for (const type of ['pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, (event) => {
      if (!press || event.pointerId !== press.id) return
      if (press.held) cancel()
      end()
    })
  }

  function begin() {
    if (!press || press.held) return
    press.held = press.wasHeld = true
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    const over = () => {
      if (press) press.held = false
    }
    if (start(over) !== false) return
    press.held = press.wasHeld = false
    document.removeEventListener('keydown', onKey, true)
    window.removeEventListener('blur', onBlur)
  }

  function end() {
    if (press) clearTimeout(press.timer)
    press = null
    document.removeEventListener('keydown', onKey, true)
    window.removeEventListener('blur', onBlur)
  }

  function onKey(event) {
    if (event.key !== 'Escape' || !press?.held) return
    event.preventDefault()
    event.stopPropagation()
    cancel()
  }

  // the window lost the focus mid-hold, so its pointer release may never come here
  function onBlur() {
    if (press?.held) cancel()
    end()
  }
}
