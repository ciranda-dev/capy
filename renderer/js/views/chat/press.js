// A button that can be pressed and held, for the composer's camera button (hold.js) and the
// camera panel's shutter (recorder.js). Pressed and held for HOLD_MS (a mouse, a pen or a
// finger) it starts something that lasts as long as the button is held; letting go ends it
// wherever the pointer is, since the button keeps the pointer captured. Escape and the window
// losing the front (or the system taking the pointer) cancel it instead. The click a hold ends
// with isn't a click: the button's own click handler never hears it.
export const HOLD_MS = 350

// allowed(): may a press begin a hold; start(over): the hold begins, false if it can't (over()
// tells this the hold ended on its own); release(): let go; cancel(): Escape, a blur or the
// system took the pointer
export function watchHold(button, { allowed, start, release, cancel }) {
  let press = null // { id, timer, held, wasHeld } from pointerdown to pointerup
  let swallow = false // the click a hold ends with isn't a click

  // Before the button's own click handler, which is added after this
  button.addEventListener('click', (event) => {
    if (!swallow) return
    swallow = false
    event.stopImmediatePropagation()
  })
  // A long press on a touch screen or a trackpad would open the page's menu
  button.addEventListener('contextmenu', (event) => event.preventDefault())

  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary || !allowed()) return
    end() // a press whose release never came here
    const timer = setTimeout(begin, HOLD_MS)
    press = { id: event.pointerId, timer, held: false, wasHeld: false }
    try {
      button.setPointerCapture(event.pointerId) // its moves and its release come here
    } catch {}
  })
  button.addEventListener('pointerup', (event) => {
    if (!press || event.pointerId !== press.id) return
    if (press.held) release()
    if (press.wasHeld) {
      swallow = true
      setTimeout(() => (swallow = false)) // the click, if any, comes before this
    }
    end()
  })
  // The system took the pointer (a touch turned into a scroll), or the capture went without a
  // release (the button hid): a press cut short. After a release this finds no press
  for (const type of ['pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, (event) => {
      if (!press || event.pointerId !== press.id) return
      if (press.held) cancel()
      end()
    })
  }

  // Held long enough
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

  // The window lost the focus mid-hold: its release may never come here
  function onBlur() {
    if (press?.held) cancel()
    end()
  }
}
