function create({ getWindow, isLocked }) {
  const waiting = []
  const loading = new WeakMap()
  let ready = null

  function watch(contents) {
    if (loading.has(contents)) return
    loading.set(contents, false)
    contents.on('did-start-navigation', (event) => {
      if (!event.isMainFrame || event.isSameDocument) return
      loading.set(contents, true)
      if (ready === contents) ready = null
    })
    contents.on('did-navigate', () => loading.set(contents, false))
  }

  function send(cmd) {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    watch(win.webContents)
    if (win.webContents === ready) win.webContents.send('app:command', cmd)
    else waiting.push({ contents: win.webContents, cmd })
  }

  // a page on its way out may still say ready after its reload started: only the new one counts
  function onReady(contents) {
    watch(contents)
    if (loading.get(contents)) return
    ready = contents
    for (const { contents: to, cmd } of waiting.splice(0)) {
      if (to === contents && !isLocked()) contents.send('app:command', cmd)
    }
  }

  return { send, onReady }
}

module.exports = { create }
