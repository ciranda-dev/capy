// 12.14: once, where a device that went on without your other devices lands, a quiet strip
// across the top of the window (fixed, so nothing moves) says how the rooms come over, with
// Dismiss. Never on a device that already had the account: that one has everything.
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { onMe } from '../../me.js'
import { comeOver } from './pairing.js'

let shown = null

export function showComeOver() {
  if (shown) return
  const root = document.createElement('div')
  root.className = 'report-strip come-over'
  root.setAttribute('role', 'status')
  const mark = document.createElement('span')
  mark.className = 'report-strip__icon'
  mark.append(icon('info'))
  const text = document.createElement('span')
  text.className = 'report-strip__text come-over__text'
  text.textContent = comeOver()
  const dismiss = document.createElement('button')
  dismiss.type = 'button'
  dismiss.className = 'btn btn--sm btn--icon btn--quiet report-strip__close'
  dismiss.setAttribute('aria-label', t('Dismiss'))
  dismiss.title = t('Dismiss')
  dismiss.append(icon('x'))
  const off = onMe((me) => {
    if (me === false) close() // logged out: not over the first run
  })
  function close() {
    off()
    root.remove()
  }
  dismiss.addEventListener('click', close)
  root.append(mark, text, dismiss)
  document.body.append(root)
  shown = root
}
