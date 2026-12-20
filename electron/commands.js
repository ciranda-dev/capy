function create({ getWindow, isLocked }) {
  let waiting = []
  const loading = new WeakMap()
  let ready = null

  function watch(contents) {
    if (loading.has(contents)) return
    loading.set(contents, false)
    contents.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) loading.set(contents, true)
    })
    contents.on('did-navigate', () => {
      loading.set(contents, false)
      if (ready === contents) ready = null
    })
    // a navigation the guard blocked, or one that failed, leaves the page that was there
    contents.on('did-stop-loading', () => {
      loading.set(contents, false)
      if (ready === contents) flush(contents)
    })
    contents.on('render-process-gone', () => {
      if (ready === contents) ready = null
    })
  }

  function send(cmd) {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    const contents = win.webContents
    watch(contents)
    if (contents === ready && !loading.get(contents)) {
      contents.send('app:command', cmd)
      return
    }
    waiting = waiting.filter((item) => item.contents === contents)
    waiting.push({ contents, cmd })
  }

  function onReady(contents) {
    watch(contents)
    ready = contents
    if (!loading.get(contents)) flush(contents)
  }

  function flush(contents) {
    for (const { contents: to, cmd } of waiting.splice(0)) {
      if (to === contents && !isLocked()) contents.send('app:command', cmd)
    }
  }

  return { send, onReady }
}

module.exports = { create }
