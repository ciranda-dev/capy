// What the privacy scenario does in the window: a real mouse and keys, and a message written
// with the screen on
// A real mouse move to the middle of the element (it scrolls it into view first)
async function hover(h, selector) {
  const box = await h.until(
    (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      el.scrollIntoView({ block: 'center' })
      const r = el.getBoundingClientRect()
      return r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
    },
    `${selector} to point at`,
    { args: [selector] }
  )
  // A window that is not the front one gets no hover from the system (macOS), whatever else is
  // open, so bring it forward first
  h.win.show()
  h.win.focus()
  await h.sleep(200)
  h.win.webContents.sendInputEvent({
    type: 'mouseMove',
    x: Math.round(box.x),
    y: Math.round(box.y)
  })
  await h.sleep(300)
}

// A message written with the screen on: its words are a decoy on the page, so this does not wait
// for them, only for one more bubble
async function sendBlind(h, text) {
  const count = await h.js(
    () => document.querySelectorAll('#pane-chat ol.messages .bubble__text').length
  )
  await h.type('#pane-chat form.composer textarea.composer__input', text)
  await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
  await h.expect(
    (n) => document.querySelectorAll('#pane-chat ol.messages .bubble__text').length > n,
    `my message "${text}" is in the room`,
    { args: [count] }
  )
}

// A real key, as the keyboard sends it (Electron's names: 'Tab', 'Down', 'Escape'), to the window
// in front
async function press(h, keyCode, modifiers = []) {
  await h.focus()
  h.win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
  h.win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
  await h.sleep(300)
}

// The room's list scrolled to its last message
function scrollToEnd(h) {
  return h.js(() => document.querySelector('#pane-chat .messages-wrap')?.scrollTo(0, 1e6))
}

// The first room of the list opened again from another pane
async function backInRoom(h) {
  await h.js(() => document.querySelector('#sidebar .room-row').click())
  await h.expect(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back in the room')
}

module.exports = { hover, press, sendBlind, scrollToEnd, backInRoom }
