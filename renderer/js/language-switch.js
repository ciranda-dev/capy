// Switching the app's language in place. A pick in Settings → Appearance, "Match my computer" (and the computer's
// own language changing under it) or the first onboarding screen applies at once: js/i18n.js writes what is on
// screen again, <html> takes its lang and dir (Arabic right to left), and the views draw again from their state.
// Nothing reloads, so the worker, a call, a secure room, a draft, an open dialog and the scroll stay. Arabic's font is
// loaded before the switch. Main then gets the new words for its menus, the tray and the notifications
// (bridge.setLook), and loads the menu-bar popover's page again in them (electron/shell.js).
import * as settings from './settings.js'
import { lang, words, wanted, setLanguage, LANGUAGES } from './i18n.js'

const ARABIC = '16px "Noto Sans Arabic"'
let queue = Promise.resolve(false)

// Applies the language this device wants, in place. Resolves with true when the page changed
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
  if (wanted() !== code) return false // picked again meanwhile: the next apply() has it
  if (!setLanguage(code)) return false
  tellMain()
  return true
}

// Main's menus, tray and notifications speak the page's language
function tellMain() {
  try {
    window.bridge?.setLook?.({ theme: settings.get('theme'), words, lang })
  } catch {}
}

// Follows the pick, "Match my computer", and the computer's language while that is on
export function start() {
  settings.onChange('language', () => apply())
  settings.onChange('languageAuto', () => apply())
  window.addEventListener?.('languagechange', () => {
    if (settings.get('languageAuto')) apply()
  })
}
