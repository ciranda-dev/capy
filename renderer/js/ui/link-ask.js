// "Open this link?": a link from a message asks before the browser opens it, showing the address as the browser
// will get it: the host in bold, the whole address under it, and a warning when the host is written in another
// alphabet or mixes alphabets (js/link-host.js). "Don't ask again" turns the question off on this device (Settings
// → Privacy & security turns it back on); a lookalike's host asks every time. Cancel has the focus, the safe
// default. A secure room has no links, and only http and https reach this (js/links.js).
import { h } from '../views/chat/dom.js'
import { Modal, modalHead, modalActions } from '../views/chat/modal.js'
import * as settings from '../settings.js'
import { describeLink, looksLikeAnother } from '../link-host.js'
import { t } from '../i18n.js'

// Resolves with true when the person says to open `href` (or was asked not to be asked), false
// otherwise
export function askToOpen(href) {
  const info = describeLink(href)
  if (!info) return Promise.resolve(false)
  const lookalike = looksLikeAnother(info)
  if (!lookalike && settings.get('askBeforeLinks') === false) return Promise.resolve(true)
  return new Promise((resolve) => {
    let answer = false
    const modal = new Modal({ label: t('Open this link?'), onClose: () => resolve(answer) })
    const cancel = h(
      'button',
      { type: 'button', class: 'btn btn--quiet', autofocus: true },
      t('Cancel')
    )
    const open = h('button', { type: 'button', class: 'btn btn--primary' }, t('Open'))
    const again = h('input', {
      type: 'checkbox',
      class: 'check link-ask__check',
      id: 'link-ask-again'
    })
    cancel.addEventListener('click', () => modal.close())
    open.addEventListener('click', () => {
      answer = true
      if (again.checked) settings.set('askBeforeLinks', false)
      modal.close()
    })
    modal.open(
      modalHead(
        t('Open this link?'),
        t('It opens in your browser, and the site sees your address.')
      ),
      h(
        'div',
        { class: 'link-ask__address', dir: 'ltr' },
        h('strong', { class: 'link-ask__host' }, info.host),
        h('span', { class: 'link-ask__url' }, info.href)
      ),
      lookalike
        ? h(
            'p',
            { class: 'modal__note modal__note--warning link-ask__warning', role: 'note' },
            info.mixed
              ? t(
                  'This address mixes letters from different alphabets, as sites that imitate another do. It reads as {name}.',
                  { name: info.shown }
                )
              : t(
                  'This address has letters from outside the Latin alphabet. It reads as {name}: check it is the site you expect.',
                  { name: info.shown }
                )
          )
        : h(
            'div',
            { class: 'link-ask__again' },
            h(
              'label',
              { class: 'check-row', for: 'link-ask-again' },
              again,
              h('span', {}, t('Don’t ask again'))
            ),
            h(
              'p',
              { class: 'input-hint link-ask__hint' },
              t('Settings → Privacy & security turns it back on.')
            )
          ),
      modalActions(cancel, open)
    )
    modal.dialog.classList.add('link-ask')
  })
}
