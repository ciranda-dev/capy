const app = document.getElementById('app')
const pane = document.getElementById('pane')
const views = new Map()
const paneListeners = new Set()
const viewListeners = new Set()
let current = null

export function register(name, hooks) {
  views.set(name, hooks)
}

let held = null

export function hold(allowed) {
  held = Array.isArray(allowed) ? allowed : null
}

export function go(name, opts = {}) {
  if (held && !held.includes(name)) return
  if (current && current !== name) views.get(current)?.hide?.()
  current = name
  app.dataset.view = name
  views.get(name)?.show?.(opts)
  for (const fn of viewListeners) fn(name)
}

export function onView(fn) {
  viewListeners.add(fn)
  return () => viewListeners.delete(fn)
}

export function currentView() {
  return current
}

export function setPane(name) {
  if (pane.dataset.pane === name) return
  pane.dataset.pane = name
  for (const fn of paneListeners) fn(name)
}

export function onPane(fn) {
  paneListeners.add(fn)
  return () => paneListeners.delete(fn)
}

export function currentPane() {
  return pane.dataset.pane
}
