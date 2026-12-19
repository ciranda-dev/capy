// The window's last word when the app's code itself didn't start. A classic script, run before
// the modules: if app.js never ran by the time the page has loaded (one of its modules failed to
// load, or threw as it was evaluated), the splash says so instead of a capybara that climbs out
// of its puddle for ever. The error itself is in DevTools' console. The words come from the
// app's own dictionaries when they load, and in English when they don't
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
