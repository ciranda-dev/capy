// Chromium on a Mac can open a refused device and hand back silence, so the system is asked first
function init({
  electron = require('electron'),
  fromApp = require('./guard').fromApp,
  platform = process.platform
} = {}) {
  const prefs = electron.systemPreferences
  let asking = Promise.resolve()

  function decided(wanted) {
    const status = new Map(wanted.map((kind) => [kind, prefs.getMediaAccessStatus(kind)]))
    const held = wanted.find((kind) => ['denied', 'restricted'].includes(status.get(kind)))
    if (held) return { kind: held, restricted: status.get(held) === 'restricted' }
    return wanted.every((kind) => status.get(kind) === 'granted') ? null : undefined
  }

  async function ask(wanted) {
    const now = decided(wanted)
    if (now !== undefined) return now
    for (const kind of wanted) {
      if (prefs.getMediaAccessStatus(kind) === 'granted') continue
      if (!(await prefs.askForMediaAccess(kind))) return { kind, restricted: false }
    }
    return null
  }

  electron.ipcMain.handle('media:access', async (evt, kinds) => {
    if (platform !== 'darwin' || !fromApp(evt) || !Array.isArray(kinds)) return null
    const wanted = ['microphone', 'camera'].filter((kind) => kinds.includes(kind))
    const now = decided(wanted)
    if (now !== undefined) return now
    // one system prompt at a time: the lobby asks for the microphone and the camera at once
    const turn = asking.then(() => ask(wanted))
    asking = turn.catch(() => {})
    return await turn
  })
}

module.exports = { init }
