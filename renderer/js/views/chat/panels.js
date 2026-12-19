// The composer's panels: the emoji picker (its Capy, Stickers and GIFs tabs too, in the room's
// composer or lent to a thread's, 12.10) and the camera panel (a photo or a video message). One
// is open at a time. A composer button about to open something (one of them, Attach's menu, a
// voice message) claims the place first, and every other open panel closes as its own Cancel
// would. A panel that holds something a close would throw away (a video message recording,
// waiting for Send or being sent) keeps its place instead: nothing closes, nothing opens, and the
// button says why (composer.js makeWay). No imports: test/panels.js reads it as it is.

const panels = new Map() // name -> { isOpen(), close(), holds() }

// isOpen(); close(): as the panel's own Cancel; holds(): whether closing it now would lose
// something
export function addPanel(name, { isOpen, close, holds = () => false }) {
  panels.set(name, { isOpen, close, holds })
}

// `name` (a panel, or what another button opens) is about to open: every other open panel closes
// and this returns null. Or one of them holds, and this returns its name having closed nothing
export function claim(name) {
  const open = []
  for (const [other, panel] of panels) {
    if (other !== name && panel.isOpen()) open.push([other, panel])
  }
  const held = open.find(([, panel]) => panel.holds())
  if (held) return held[0]
  for (const [, panel] of open) panel.close()
  return null
}
