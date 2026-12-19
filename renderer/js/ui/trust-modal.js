// The trust dialogs' shell: a native <dialog> in the settings' modal style
import { t } from '../i18n.js'
import { icon } from './icons.js'

// A closeLabel of null puts Close in the corner as an X instead (last in the tab order)
export function modal(title, lines, kind = '', closeLabel = t('Close')) {
  const shell = shellOf('set-modal trust-modal' + (kind ? ' ' + kind : ''))
  const { dialog } = shell
  const heading = el('h2', 'set-modal__title', title)
  heading.id = 'trust-modal-title-' + Math.random().toString(36).slice(2)
  dialog.setAttribute('aria-labelledby', heading.id)
  dialog.append(heading)
  for (const line of lines) dialog.append(el('p', 'set-modal__sub', line))
  const body = el('div', 'trust-modal__body')
  const actions = el('div', 'actions trust-modal__actions')
  const corner = closeLabel === null
  const close = corner
    ? button('', 'btn btn--icon btn--quiet set-modal__close')
    : button(closeLabel, 'btn btn--quiet')
  dialog.append(body, actions)
  if (corner) {
    close.setAttribute('aria-label', t('Close'))
    close.title = t('Close')
    close.append(icon('x'))
    dialog.append(close)
  } else {
    actions.append(close)
  }
  close.addEventListener('click', () => dialog.close())
  const open = shell.open
  return Object.assign(shell, { body, actions, open: () => open(close) })
}

// Escape, a click beside it or close() closes it, gives the focus back and calls `onclose`
export function shellOf(className) {
  const returnFocus = document.activeElement
  const dialog = el('dialog', className)
  const handle = {
    dialog,
    onclose: null,
    open(focus) {
      document.body.append(dialog)
      dialog.showModal()
      focus?.focus()
    },
    close() {
      dialog.close()
    }
  }
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close()
  })
  dialog.addEventListener('close', () => {
    handle.onclose?.()
    dialog.remove()
    if (returnFocus && returnFocus.isConnected) returnFocus.focus()
  })
  return handle
}

export function button(text, className) {
  const element = el('button', className, text)
  element.type = 'button'
  return element
}

export function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}
