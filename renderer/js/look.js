;(function () {
  const root = document.documentElement
  const light = window.matchMedia('(prefers-color-scheme: light)')
  const CODES = [
    'en',
    'pt-BR',
    'es',
    'ar',
    'zh-CN',
    'fr',
    'it',
    'de',
    'nl',
    'pl',
    'ru',
    'uk',
    'tr',
    'ja',
    'ko',
    'hi'
  ]
  const RTL = ['ar']
  let language = null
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
