import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { attempt, listOf, safely } from '../../safe.js'
import { hero, panel, rows, row, button } from './ui.js'

let itemsOf = () => []
const changed = new Set()
let queued = false

// after every listener of the push, the extension's own among them: the items then read what it changed
for (const type of ['identity', 'orgs', 'org', 'org-changed']) {
  bus.on(type, () => {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      for (const fn of changed) attempt(fn)
    })
  })
}

export const id = 'organisations'
export const label = () => t('Organisations')
export const blurb = () => t('Your companies on Capy')
export const navIcon = 'layers'
export const tone = 2

export function setSettingsItems(fn) {
  itemsOf = fn
}

export function onItems(fn) {
  changed.add(fn)
  return () => changed.delete(fn)
}

export function items() {
  return attempt(() => listOf(itemsOf()), [])
}

export function render(root) {
  const paint = () => {
    const all = items()
    const orgs = all.filter((item) => item.actions)
    const head = hero({
      eyebrow: label(),
      title: label(),
      lede: t(
        'Your personal rooms stay yours: no organisation sees them, and leaving one never touches them.'
      ),
      actions: all
        .filter((item) => item.run)
        .map((item, i) => act(item, i === 0 ? 'btn btn--primary' : 'btn'))
    }).head
    const list = orgs.map((org) =>
      row({
        icon: org.icon,
        tone,
        title: org.label,
        description: org.description,
        actions: org.actions.map((item) =>
          act(item, item.danger ? 'btn btn--sm btn--danger' : 'btn btn--sm')
        )
      })
    )
    root.replaceChildren(head, panel({}, rows(...list)))
  }
  onItems(() => root.isConnected && paint())
  return { show: paint }
}

function act(item, className) {
  const element = button(item.label, className)
  element.addEventListener('click', safely(item.run))
  return element
}
