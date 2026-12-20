const MAX_WAITING = 10

function create({ getWindow, openWindow, isLocked }) {
  let waiting = []
  let ready = null
  const watched = new WeakSet()
  const loading = new WeakSet()
  const failed = new WeakSet()

  function watch(contents) {
    if (watched.has(contents)) return
    watched.add(contents)
    contents.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) loading.add(contents)
    })
    contents.on('did-navigate', () => {
      failed.delete(contents)
      forget(contents)
    })
    // an error page commits with no did-navigate
    contents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
      if (!isMainFrame) return
      failed.add(contents)
      forget(contents)
      waiting = waiting.filter((item) => item.contents !== contents)
    })
    // a navigation the guard blocked leaves the page that was there
    contents.on('did-stop-loading', () => {
      loading.delete(contents)
      if (ready === contents) flush(contents)
    })
    contents.on('render-process-gone', () => forget(contents))
  }

  function forget(contents) {
    if (ready === contents) ready = null
  }

  function send(cmd) {
    if (!getWindow()) openWindow()
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    const contents = win.webContents
    watch(contents)
    if (failed.has(contents)) return
    if (contents === ready && !loading.has(contents)) {
      contents.send('app:command', cmd)
      return
    }
    waiting = waiting.filter((item) => item.contents === contents)
    waiting.push({ contents, cmd })
    if (waiting.length > MAX_WAITING) waiting.shift()
  }

  function onReady(contents) {
    watch(contents)
    ready = contents
    if (!loading.has(contents)) flush(contents)
  }

  function flush(contents) {
    for (const { contents: to, cmd } of waiting.splice(0)) {
      if (to === contents && !isLocked()) contents.send('app:command', cmd)
    }
  }

  return { send, onReady }
}

module.exports = { create, MAX_WAITING }
