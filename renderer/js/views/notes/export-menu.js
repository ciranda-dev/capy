import { t } from '../../i18n.js'
import { report } from '../../safe.js'
import { icon } from '../../ui/icons.js'
import { copyText } from '../../copy.js'
import { fitLabel } from '../../ui/fit.js'
import { showMenu } from '../chat/popups.js'
import { el } from './state.js'

// What the Export button says lasts through the pane's redraws
let exportSaid = { text: null, copied: false, busy: false, timer: null }

let exportShown = null // { button, label } on screen

function paintExport() {
  if (!exportShown || !exportShown.button.isConnected) return
  const { button, label } = exportShown
  label.show(exportSaid.text || t('Export'))
  button.classList.toggle('is-copied', exportSaid.copied)
  if (exportSaid.busy) button.setAttribute('aria-busy', 'true')
  else button.removeAttribute('aria-busy')
}

function sayExport(text, { copied = false, busy = false, brief = false } = {}) {
  clearTimeout(exportSaid.timer)
  exportSaid = { text, copied, busy, timer: null }
  if (brief) exportSaid.timer = setTimeout(() => sayExport(null), 1600)
  paintExport()
}

export function exportButton(offers) {
  const label = fitLabel([
    t('Export'),
    t('Copied'),
    t("Couldn't copy"),
    t('Saving…'),
    t("Couldn't save")
  ])
  const button = el('button', 'btn notes__copy notes__export')
  button.type = 'button'
  button.setAttribute('aria-haspopup', 'menu')
  // its label is its name: a screen reader hears Copied, Saving… or Couldn't save
  button.setAttribute('aria-live', 'polite')
  button.append(icon('download'), label.element, icon('chevronDown'))
  exportShown = { button, label }
  paintExport()
  const run = (offer) => {
    if (offer.copy) {
      copyText(offer.copy()).then((ok) =>
        sayExport(ok ? t('Copied') : t("Couldn't copy"), { copied: ok, brief: true })
      )
      return
    }
    const steps = {
      busy: () => sayExport(t('Saving…'), { busy: true }),
      ready: () => sayExport(null)
    }
    Promise.resolve()
      .then(() => offer.save(steps))
      .then(
        (result) => sayExport(result === 'failed' ? t("Couldn't save") : null, { brief: true }),
        (err) => {
          report(err)
          sayExport(t("Couldn't save"), { brief: true })
        }
      )
  }
  button.addEventListener('click', () => {
    if (exportSaid.busy) return // a PDF is being drawn
    showMenu(
      button,
      offers.map((offer) => ({ label: offer.label, run: () => run(offer) })),
      { align: 'end' }
    )
  })
  return button
}
