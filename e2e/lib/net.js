// the app's guard owns onBeforeRequest (one listener per event), so watch only sends and errors
const { app, session } = require('electron')

const LOCAL = new Set(['file:', 'data:', 'blob:', 'devtools:', 'chrome-extension:', 'chrome:'])

function watchRequests() {
  const seen = []
  const watched = new Set()
  const watch = (ses) => {
    if (!ses || watched.has(ses)) return
    watched.add(ses)
    ses.webRequest.onSendHeaders((details) => seen.push({ url: details.url, sent: true }))
    ses.webRequest.onErrorOccurred((details) =>
      seen.push({ url: details.url, sent: false, error: details.error })
    )
  }
  watch(session.defaultSession)
  app.on('web-contents-created', (event, contents) => watch(contents.session))

  function web() {
    return seen.filter(({ url }) => {
      let parsed
      try {
        parsed = new URL(url)
      } catch {
        return true
      }
      if (LOCAL.has(parsed.protocol)) return false
      return !(parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1')
    })
  }

  return { seen, web }
}

module.exports = { watchRequests }
