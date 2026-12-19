// Every request the app's windows make, watched from the main process: what went out
// (`onSendHeaders`) and what was stopped (`onErrorOccurred`, e.g. the guard's cancel). The app's
// guard owns `onBeforeRequest` (one listener per event), so this never touches it.
//
//   const { watchRequests } = require('../lib/net')
//   const net = watchRequests()          // at the start of a role
//   ...
//   h.check(net.web().length === 0, 'no web request from any window')
//
// `web()` is every request that isn't the app's own files, data in memory, DevTools or this
// device's blob server on 127.0.0.1 (the only HTTP Capy talks to), sent or stopped.
const { app, session } = require('electron')

const LOCAL = new Set(['file:', 'data:', 'blob:', 'devtools:', 'chrome-extension:', 'chrome:'])

function watchRequests() {
  const seen = [] // { url, sent, error }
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
