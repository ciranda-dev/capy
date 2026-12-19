const panels = new Map()

export function addPanel(name, { isOpen, close, holds = () => false }) {
  panels.set(name, { isOpen, close, holds })
}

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
