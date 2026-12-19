// The menu bar's capybara, for a scenario that looks at its popover. Capy's shell makes the
// popover on the first click of the icon (electron/shell.js), and no test can click the menu
// bar, so requiring this module at the top of a scenario (before the app starts) keeps the Tray
// the app makes; `click()` then sends it a click, as macOS does, and `popover()` resolves with
// the popover's window once it has loaded. In the runner (plain Node) it does nothing
const electron = process.versions.electron ? require('electron') : {}
const { Tray, BrowserWindow } = electron

const trays = []
if (Tray && !Tray.prototype.e2eKept) {
  // The shell names its icon right after making it: that's where the Tray is kept
  const setToolTip = Tray.prototype.setToolTip
  Tray.prototype.setToolTip = function (...args) {
    if (!trays.includes(this)) trays.push(this)
    return setToolTip.apply(this, args)
  }
  Tray.prototype.e2eKept = true
}

module.exports = function tray(h) {
  // A click on the menu bar's icon: the popover opens (or closes, if it was open)
  async function click() {
    const icon = await h.poll(() => trays.find((item) => !item.isDestroyed()), 'the menu-bar icon')
    icon.emit('click')
  }

  // The popover's window once it has loaded (it opens on the first click)
  async function popover(ms = 30000) {
    const find = () =>
      BrowserWindow.getAllWindows().find((win) =>
        win.webContents.getURL().endsWith('/renderer/tray/index.html')
      )
    if (!find()) await click()
    return h.poll(
      () => {
        const win = find()
        return win && !win.webContents.isLoading() ? win : null
      },
      'the menu-bar popover',
      ms
    )
  }

  return { click, popover }
}
