// The call's side panel: a tab bar over one content area, the tabs registered here and
// drawn by call.js in order. A tab is
//
//   { id, label, order, primary?, render(content, panel), opened?(panel), dot?(panel) }
//
// A primary tab has a place in the tab row; the others are in the row's More, whose slot is
// lit while one of them shows, so the row never grows past four tabs and More.
//
// render draws the tab into `content` (it may keep its own element across draws), opened
// runs when it's picked, and dot says whether it has something new: a dot on the tab while
// another one shows. `panel` is the call's { roomId, callId, who(key), owner, refresh() },
// refresh() drawing the panel again. Insights, Transcript and Messages are the call's own;
// the Agenda goes first: addPanelTab({ id: 'agenda', label: 'Agenda', order: 0, … })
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
