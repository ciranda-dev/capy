import { h } from './dom.js'
import { t } from '../../i18n.js'
import { attempt, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

let current = null

function bodyOf(children) {
  const out = []
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue
    if (typeof child === 'function') {
      const built = attempt(child, undefined)
      if (built === undefined) out.push(brokenItem('p'))
      else if (built !== null && built !== false) out.push(built)
    } else out.push(child)
  }
  return out
}

export class Modal {
  constructor({ label, onClose = () => {} } = {}) {
    this.onClose = typeof onClose === 'function' ? onClose : () => {}
    this.previous = attempt(() => document.activeElement, null)
    this.dialog = h('div', {
      class: 'modal-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': textOf(label, 200)
    })
    this.overlay = h('div', { class: 'modal-overlay' }, this.dialog)
    this.overlay.addEventListener(
      'mousedown',
      safely((event) => {
        if (event.target === this.overlay) this.close()
      })
    )
    this.onKey = (event) => {
      try {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          this.close()
        } else if (event.key === 'Tab') {
          this.trap(event)
        }
      } catch (err) {
        report(err)
        if (event?.key === 'Escape') this.close()
      }
    }
  }

  fill(children) {
    try {
      this.dialog.replaceChildren(...bodyOf(children))
    } catch (err) {
      report(err)
      const close = h('button', { type: 'button', class: 'btn' }, t('Close'))
      close.addEventListener(
        'click',
        safely(() => this.close())
      )
      attempt(() => this.dialog.replaceChildren(brokenItem('p'), close), null)
    }
  }

  setContent(...children) {
    this.fill(children)
    this.focusFirst()
  }

  open(...children) {
    if (current && current !== this) attempt(() => current.close(), null)
    current = this
    this.fill(children)
    document.body.append(this.overlay)
    document.addEventListener('keydown', this.onKey, true)
    this.focusFirst()
    return this
  }

  close() {
    if (!this.overlay.isConnected) return
    attempt(() => document.removeEventListener('keydown', this.onKey, true), null)
    attempt(() => this.overlay.remove(), null)
    if (current === this) current = null
    attempt(() => {
      if (this.previous?.isConnected) this.previous.focus()
    }, null)
    attempt(() => this.onClose(), null)
  }

  get isOpen() {
    return this.overlay.isConnected
  }

  focusFirst() {
    setTimeout(
      safely(() => {
        const target =
          this.dialog.querySelector('[autofocus]') ||
          this.dialog.querySelector(
            'input:not([disabled]), textarea:not([disabled]), button:not([disabled])'
          )
        target?.focus()
      }),
      0
    )
  }

  trap(event) {
    const focusable = [
      ...this.dialog.querySelectorAll(
        'input, button, textarea, select, [tabindex]:not([tabindex="-1"])'
      )
    ].filter((element) => !element.disabled && element.offsetParent !== null)
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }
}

export function modalHead(title, lede) {
  const words = (value) => (value instanceof Node ? value : textOf(value))
  try {
    return h(
      'div',
      { class: 'modal__head' },
      h('h2', { class: 'modal__title' }, words(title)),
      lede ? h('p', { class: 'modal__sub' }, words(lede)) : null
    )
  } catch (err) {
    report(err)
    return brokenItem('div')
  }
}

export function modalActions(...buttons) {
  try {
    return h('div', { class: 'actions' }, ...buttons)
  } catch (err) {
    report(err)
    return h('div', { class: 'actions' })
  }
}
