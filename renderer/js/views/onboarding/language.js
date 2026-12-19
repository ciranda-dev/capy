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

  box.addEventListener('pick', () => pick(box.value))

  function pick(code) {
    settings.set('languageAuto', false)
    if (settings.get('language') !== code) settings.set('language', code)
  }
  const off = onLanguage(() => {
    if (!element.isConnected) return off()
    if (box.value !== lang) box.value = lang
  })

  return element
}

function mark(code) {
  const ring = h('span', { class: 'ob-lang__flag', 'aria-hidden': 'true' })
  ring.append(flag(code))
  return ring
}
