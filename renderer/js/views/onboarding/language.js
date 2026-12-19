// The language, on the first screen: Capy's own select (ui/select.js) with the app's languages,
// each named in itself and with its flag (the art of Settings → Appearance, settings/flags.js).
// A pick saves the device setting that Settings → Appearance keeps, and the page speaks it at
// once, in place (js/language-switch.js): this screen stays where it is, and what it
// says is written again in the language picked.
import * as settings from '../../settings.js'
import { t, lang, LANGUAGES, onLanguage } from '../../i18n.js'
import { select } from '../../ui/select.js'
import { flag } from '../settings/flags.js'
import { h } from './dom.js'

export function languagePicker() {
  const box = select({
    label: t('Language'),
    className: 'input input--select ob-lang__select',
    options: LANGUAGES.map((language) => ({
      value: language.code,
      label: language.name,
      lang: language.code,
      icon: () => mark(language.code)
    })),
    value: lang
  })
  const element = h('div', { class: 'ob-lang' }, box)

  // Every pick, the one in use too (`pick`, where `change` is only for another one)
  box.addEventListener('pick', () => pick(box.value))

  function pick(code) {
    settings.set('languageAuto', false) // a pick here is the person's own, not the computer's
    if (settings.get('language') !== code) settings.set('language', code)
  }
  // The select shows the language the page speaks (another window's pick, Match my computer)
  const off = onLanguage(() => {
    if (!element.isConnected) return off()
    if (box.value !== lang) box.value = lang
  })

  return element
}

// The flag in a small circle; decorative, since the name beside it says the language
function mark(code) {
  const ring = h('span', { class: 'ob-lang__flag', 'aria-hidden': 'true' })
  ring.append(flag(code))
  return ring
}
