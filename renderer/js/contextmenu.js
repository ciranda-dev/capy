import * as events from './events.js'
import { t } from './i18n.js'
import { copyImage } from './copy.js'

const bridge = window.bridge

export function mountContextMenu() {
  document.addEventListener('contextmenu', onContextMenu)
  bridge.onContextCommand?.((command) => onCommand(command))
}

function onContextMenu(event) {
  if (event.defaultPrevented) return
  const items = itemsFor(event)
  if (!items.length) return
  event.preventDefault()
  bridge.showContextMenu?.({ items })
}

function itemsFor(event) {
  const target = event.target
  if (!target || typeof target.closest !== 'function') return []
  const items = []
  const field = target.closest(
    'textarea:not([readonly]):not([disabled]), [contenteditable="true"], input:not([readonly]):not([disabled]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="file"])'
  )
  const box = target.closest('input, textarea')
  const selected =
    String(window.getSelection?.() || '') ||
    (typeof box?.selectionStart === 'number'
      ? box.value.slice(box.selectionStart, box.selectionEnd)
      : '')
  const link = target.closest('a[href], [data-link]')
  const image = target.closest('img')
  if (selected.trim()) items.push({ id: 'copy', label: t('Copy') })
  events.emit('context-menu', { element: target, items })
  if (field) {
    if (selected) items.push({ id: 'cut', label: t('Cut') })
    items.push({ id: 'paste', label: t('Paste') })
    items.push({ id: 'selectAll', label: t('Select All') })
  }
  if (link) {
    items.push({ id: 'copy-link', label: t('Copy link'), value: link.dataset.link || link.href })
  }
  const hasImage = items.some((item) => item.id === 'copy-image')
  if (image && !hasImage) {
    items.push({ id: 'copy-image', label: t('Copy image'), value: image.src })
  }
  return items
}

function onCommand(command) {
  if (!command || typeof command.id !== 'string') return
  if (command.id === 'copy-image') copyImage(command.value)
  else events.emit('context-command', { id: command.id, value: command.value })
}
