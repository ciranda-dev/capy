import { t } from '../../i18n.js'
import { el, button as uiButton } from './ui.js'
import { attempt, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

export function confirmDialog(options) {
  return new Promise((resolve) => {
    const made = { dialog: null }
    try {
      buildDialog(options, resolve, made)
    } catch (err) {
      report(err)
      attempt(() => made.dialog?.remove(), null)
      resolve(false)
    }
  })
}

function buildDialog(
  {
    title,
    body,
    value = null,
    warning,
    confirmLabel,
    cancelLabel = null,
    danger = false,
    check = null,
    foot = null,
    hold = false,
    extra = null
  } = {},
  resolve,
  made
) {
  {
    const returnFocus = attempt(() => document.activeElement, null)
    const dialog = el('dialog', 'set-modal')
    made.dialog = dialog
    dialog.setAttribute('aria-labelledby', 'set-modal-title')

    const heading = el('h2', 'set-modal__title', textOf(title))
    heading.id = 'set-modal-title'
    dialog.append(heading)
    for (const text of body === undefined ? [] : Array.isArray(body) ? body : [body]) {
      dialog.append(el('p', 'set-modal__sub', textOf(text)))
    }

    if (value) dialog.append(el('p', 'set-modal__value mono', textOf(value)))

    if (warning) {
      const box = el('p', 'set-modal__warning')
      const words = el('span', '')
      if (typeof warning === 'object') {
        words.append(
          el('strong', 'set-modal__warning-title', textOf(warning.title)),
          textOf(warning.text)
        )
      } else words.textContent = textOf(warning)
      box.append(el('span', 'set-modal__warning-mark', '!'), words)
      dialog.append(box)
    }

    const cancel = el('button', 'btn btn--quiet', cancelLabel ? textOf(cancelLabel) : t('Cancel'))
    cancel.type = 'button'
    const confirm = el(
      'button',
      'btn ' + (danger ? 'btn--danger' : 'btn--primary'),
      textOf(confirmLabel)
    )
    confirm.type = 'button'

    let box = null
    if (check) {
      const label = el('label', 'check-row set-modal__check')
      box = el('input', 'check')
      box.type = 'checkbox'
      label.append(box, el('span', '', textOf(check)))
      confirm.disabled = true
      box.addEventListener('change', () => {
        confirm.disabled = !box.checked
      })
      dialog.append(label)
    }

    if (foot) dialog.append(el('p', 'set-modal__foot', textOf(foot)))

    const actions = el('div', 'actions')
    let other = null
    if (extra) {
      other = el('button', 'btn', textOf(extra.label))
      other.type = 'button'
      actions.append(cancel, other, confirm)
    } else {
      actions.append(cancel, confirm)
    }
    dialog.append(actions)
    document.body.append(dialog)

    let result = false
    let busy = false
    let refocus = true
    cancel.addEventListener(
      'click',
      safely(() => dialog.close())
    )
    if (other) {
      other.addEventListener(
        'click',
        safely(() => {
          dialog.close()
          extra.onClick?.()
        })
      )
    }
    confirm.addEventListener(
      'click',
      safely(() => {
        if (busy) return
        if (!hold) {
          result = true
          dialog.close()
          return
        }
        busy = true
        confirm.classList.add('is-busy')
        confirm.setAttribute('aria-busy', 'true')
        for (const control of [cancel, other, box]) if (control) control.disabled = true
        resolve({
          close() {
            refocus = false
            if (dialog.open) dialog.close()
            dialog.remove()
          }
        })
      })
    )
    dialog.addEventListener('keydown', (event) => {
      if (busy && event.key === 'Escape') event.preventDefault()
    })
    dialog.addEventListener('cancel', (event) => {
      if (busy) event.preventDefault()
    })
    dialog.addEventListener('close', () => {
      try {
        dialog.remove()
        if (refocus && returnFocus && returnFocus.isConnected) returnFocus.focus()
      } catch (err) {
        report(err)
      }
      resolve(result)
    })
    dialog.addEventListener(
      'click',
      safely((event) => {
        if (event.target === dialog && !busy) dialog.close()
      })
    )

    try {
      dialog.showModal()
    } catch (err) {
      report(err)
      dialog.remove()
      resolve(false)
      return dialog
    }
    attempt(() => cancel.focus(), null)
    return dialog
  }
}

export function guardPane(build) {
  return (root, context) => {
    let hooks = {}
    let shown = false
    const mount = () => {
      try {
        root.replaceChildren()
        const made = build(root, context)
        hooks = made && typeof made === 'object' ? made : {}
        return true
      } catch (err) {
        report(err)
        hooks = {}
        const retry = uiButton(t('Try again'))
        retry.addEventListener(
          'click',
          safely(() => {
            if (mount() && shown) hooks.show?.()
          })
        )
        attempt(() => root.replaceChildren(brokenItem('p', 'set-hint'), retry), null)
        return false
      }
    }
    mount()
    return {
      show(intent) {
        shown = true
        attempt(() => hooks.show?.(intent), null)
      },
      hide() {
        shown = false
        attempt(() => hooks.hide?.(), null)
      }
    }
  }
}
