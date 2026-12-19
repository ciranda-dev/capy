import * as settings from './settings.js'
import { lang, words, wanted, setLanguage, LANGUAGES } from './i18n.js'

const ARABIC = '16px "Noto Sans Arabic"'
let queue = Promise.resolve(false)

export function apply() {
  queue = queue.then(switchTo, switchTo)
  return queue
}

async function switchTo() {
  const code = wanted()
  if (code === lang) return false
  if (LANGUAGES.find((item) => item.code === code)?.rtl) {
    try {
      await document.fonts?.load?.(ARABIC, 'العربية')
    } catch {}
  }
  if (wanted() !== code) return false
  if (!setLanguage(code)) return false
  tellMain()
  return true
}

function tellMain() {
  try {
    window.bridge?.setLook?.({ theme: settings.get('theme'), words, lang })
  } catch {}
}

export function start() {
  settings.onChange('language', () => apply())
  settings.onChange('languageAuto', () => apply())
  window.addEventListener?.('languagechange', () => {
    if (settings.get('languageAuto')) apply()
  })
}
