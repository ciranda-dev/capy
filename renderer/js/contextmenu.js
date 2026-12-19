// The right-click menu: the system's own menu, with what Capy can copy in it. The window says what the right-click found
// (the text selected, a field, a link, a photo, a message), main shows the menu (electron/contextmenu.js) and the item picked comes back here.
// A photo is drawn here, as only a page can read an image. A secure room has no menu: nothing leaves it.
import * as events from './events.js'
import { t } from './i18n.js'
import { copyImage } from './copy.js'

const bridge = window.bridge

export function mountContextMenu() {
  document.addEventListener('contextmenu', onContextMenu)
  bridge.onContextCommand?.((command) => onCommand(command))
}

function onContextMenu(event) {
  if (event.defaultPrevented) return // the app's own menu took it (a room's row)
  const items = itemsFor(event)
  if (!items.length) return
  event.preventDefault()
  bridge.showContextMenu?.({ items })
}

// What the right-click found, in the order the system's menu has them
function itemsFor(event) {
  const target = event.target
  if (!target || typeof target.closest !== 'function') return []
  const items = []
  const field = target.closest(
    'textarea:not([readonly]):not([disabled]), [contenteditable="true"], input:not([readonly]):not([disabled]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="file"])'
  )
  // The text selected in a field is the field's own, not always the page's
  const box = target.closest('input, textarea')
  const selected =
    String(window.getSelection?.() || '') ||
    (typeof box?.selectionStart === 'number'
      ? box.value.slice(box.selectionStart, box.selectionEnd)
      : '')
  const link = target.closest('a[href], [data-link]') // a message's link (ui/link.js)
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
  // The photo under the pointer, unless the message already offered it
  const hasImage = items.some((item) => item.id === 'copy-image')
  if (image && !hasImage) {
    items.push({ id: 'copy-image', label: t('Copy image'), value: image.src })
  }
  return items
}

// What main couldn't do: a photo, as a PNG this window draws, and what only the views do with a message, Edit and Translate (chat/messages.js)
function onCommand(command) {
  if (!command || typeof command.id !== 'string') return
  if (command.id === 'copy-image') copyImage(command.value)
  else events.emit('context-command', { id: command.id, value: command.value })
}
