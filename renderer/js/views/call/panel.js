const tabs = []

export function addPanelTab(tab) {
  const i = tabs.findIndex((other) => other.id === tab.id)
  if (i !== -1) tabs.splice(i, 1)
  tabs.push(tab)
  tabs.sort((a, b) => a.order - b.order)
}

export function panelTabs() {
  return tabs
}

export function primaryTabs(shown = tabs) {
  return shown.filter((tab) => tab.primary)
}

export function overflowTabs(shown = tabs) {
  return shown.filter((tab) => !tab.primary)
}

export function panelTabOf(id) {
  return tabs.find((tab) => tab.id === id) || tabs[0]
}
