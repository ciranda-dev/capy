// a classic script, so it still runs when one of the app's modules fails to load or throws
;(function () {
  const MESSAGE = "Capy couldn't start. Quit and open it again."
  window.addEventListener('load', function () {
    if (window.capyStarted) return
    const splash = document.getElementById('splash')
    const status = document.getElementById('splash-status')
    if (!splash || !status) return
    splash.classList.add('splash--error')
    status.textContent = MESSAGE
    import('./i18n.js')
      .then(function (i18n) {
        if (!window.capyStarted) status.textContent = i18n.t(MESSAGE)
      })
      .catch(function () {})
  })
})()
