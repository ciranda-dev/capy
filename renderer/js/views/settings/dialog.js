// A confirmation dialog shaped like Lario's modal: title, a line, a warm warning box, an optional box to tick, an
// optional small footnote (what removing a device can't undo), and the actions split left/right. It's a native
// <dialog>, so focus stays inside, Escape closes it and focus goes back where it was.
// `hold` keeps it up once confirmed, busy and uncancellable (the confirm turns .is-busy at once; Cancel, the tick and
// any other button go off; Escape and the backdrop do nothing): it answers { close } instead of true, for a caller that
// takes it down itself (a log out, while the worker runs it). `extra`: { label, onClick }, a secondary button between
// Cancel and the confirm, which closes it ("no") and then runs onClick
import { t } from '../../i18n.js'
import { el, button as uiButton } from './ui.js'
import { attempt, report, safely, textOf } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'

// Never leaves the screen behind a veil: a dialog that can't be built or shown goes away and
// answers "no", and a close always answers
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
    warning,
    confirmLabel,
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
    for (const text of Array.isArray(body) ? body : [body]) {
      dialog.append(el('p', 'set-modal__sub', textOf(text)))
    }

    if (warning) {
      const box = el('p', 'set-modal__warning')
      box.append(el('span', 'set-modal__warning-mark', '!'), el('span', '', textOf(warning)))
      dialog.append(box)
    }

    // a quiet Cancel, which has the focus (below); the danger button never does
    const cancel = el('button', 'btn btn--quiet', t('Cancel'))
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
    let busy = false // held, once confirmed: nothing in it answers any more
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
            refocus = false // the cover, or the first screen, has the focus now
            if (dialog.open) dialog.close()
            dialog.remove()
          }
        })
      })
    )
    // Escape: closes it, unless it is held (the key itself kept, so no close request is made)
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
    // a click on the backdrop cancels (never once it is held)
    dialog.addEventListener(
      'click',
      safely((event) => {
        if (event.target === dialog && !busy) dialog.close()
      })
    )

    try {
      dialog.showModal()
    } catch (err) {
      // it can't be shown: no dialog stays in the page, and the answer is no
      report(err)
      dialog.remove()
      resolve(false)
      return dialog
    }
    attempt(() => cancel.focus(), null)
    return dialog
  }
}

// A settings tab's render(root, context) that never throws to the settings screen: a tab that
// can't be built says so, with a Try again that builds it again, and its show and hide hooks
// are guarded. settings.js builds each tab once and keeps what render returns, so this gives it
// hooks that follow whatever is built now.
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
