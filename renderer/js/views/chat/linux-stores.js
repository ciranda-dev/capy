// The AppImage stays and keeps updating itself over the air; the Snap Store has Capy too, on its beta channel (its
// stable channel is closed). For someone running the AppImage (the worker's update-status says place.kind 'appimage'), a
// quiet card in the sidebar says so once: the command that installs the snap, with Copy (copy.js: never while a secure
// room is on screen), and Got it, kept on this device. Nothing in it moves anyone off the AppImage, it opens no web
// page, and it names no store that doesn't list Capy (package.json#capy.flathub stays unused until Flathub does). An
// earlier card ("Capy on Linux now comes from Flathub or the Snap Store") was remembered under another key: whoever put
// that one away still sees this one, which says the AppImage goes on
import { t } from '../../i18n.js'
import * as events from '../../events.js'
import { canCopy, copyButton } from '../../copy.js'
import { h } from './dom.js'

export const SNAP_INSTALL = 'sudo snap install capy --beta'

const SEEN = 'capy:linux-snap-seen'

function seen() {
  try {
    return localStorage.getItem(SEEN) === '1'
  } catch {
    return false
  }
}

function remember() {
  try {
    localStorage.setItem(SEEN, '1')
  } catch {}
}

export function mountLinuxStores() {
  const card = h('div', { class: 'side__update side__update--stores' })
  card.hidden = true
  let drawn = false

  function draw() {
    const ok = h('button', { type: 'button', class: 'btn side__update-later' }, t('Got it'))
    ok.addEventListener('click', () => {
      remember()
      card.hidden = true
    })
    const code = h('code', { class: 'side__update-code mono' }, SNAP_INSTALL)
    code.dir = 'ltr'
    const command = h('div', { class: 'side__update-command' }, code)
    if (canCopy()) {
      command.append(
        copyButton(SNAP_INSTALL, {
          label: t('Copy'),
          text: true,
          className: 'btn--sm side__update-copy'
        })
      )
    }
    card.replaceChildren(
      h('span', { class: 'side__update-title' }, t('Capy is also in the Snap Store')),
      h(
        'p',
        { class: 'side__update-body' },
        t(
          'This AppImage keeps updating itself, so nothing needs to change. If you’d rather have the snap, add it as a new device from the one that keeps your 24 words (Settings → Devices → Add a device), once it’s installed with this command:'
        )
      ),
      command,
      h('div', { class: 'actions actions--fill side__update-actions' }, ok)
    )
    drawn = true
  }

  events.on('update-status', (status) => {
    if (status?.place?.kind !== 'appimage' || seen()) return
    if (!drawn) draw()
    card.hidden = false
  })

  return { card }
}
