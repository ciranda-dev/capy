// The look of Settings → Appearance on <html>: data-theme ('dark' or 'light', with System resolved
// from the computer), data-accent (0-4), lang and dir (Arabic is right to left). A classic script
// in <head>, so it runs before the first paint; it reads the settings straight from localStorage,
// the way js/settings.js keeps them. It applies again when the computer's theme changes, when
// another window changes the settings (the menu-bar popover follows the main window) and on a
// 'capy:look' event (the window that changed them). lang and dir are set here once, as the page
// loads: after that the window's js/i18n.js keeps them, and the popover, whose words are read once,
// is loaded again by main in a new language.
;(function () {
  const root = document.documentElement
  const light = window.matchMedia('(prefers-color-scheme: light)')
  // Capy's languages (js/i18n.js has the same list; this script runs before any module)
  const CODES = ['en', 'pt-BR', 'es', 'ar']
  const RTL = ['ar']
  let language = null
  // "Match my computer": the first of the computer's languages that Capy speaks
  function computer() {
    for (const locale of navigator.languages || []) {
      const base = String(locale).toLowerCase().split(/[-_]/)[0]
      const code = CODES.find((item) => item.toLowerCase().split('-')[0] === base)
      if (code) return code
    }
    return 'en'
  }
  function apply() {
    let values = {}
    try {
      values = JSON.parse(localStorage.getItem('capy:settings') || '{}') || {}
    } catch {}
    const theme = values.theme === 'light' || values.theme === 'system' ? values.theme : 'dark'
    root.dataset.theme = theme === 'system' ? (light.matches ? 'light' : 'dark') : theme
    root.dataset.accent = String([0, 1, 2, 3, 4].includes(values.accent) ? values.accent : 0)
    if (language === null) {
      const picked = values.languageAuto === true ? computer() : values.language
      language = CODES.includes(picked) ? picked : 'en'
      root.lang = language
      root.dir = RTL.includes(language) ? 'rtl' : 'ltr'
    }
  }
  apply()
  light.addEventListener('change', apply)
  window.addEventListener('storage', (event) => {
    if (event.key === 'capy:settings') apply()
  })
  window.addEventListener('capy:look', apply)
})()
