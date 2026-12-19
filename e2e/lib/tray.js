const electron = process.versions.electron ? require('electron') : {}
const { Tray, BrowserWindow } = electron

const trays = []
if (Tray && !Tray.prototype.e2eKept) {
  const setToolTip = Tray.prototype.setToolTip
  Tray.prototype.setToolTip = function (...args) {
    if (!trays.includes(this)) trays.push(this)
    return setToolTip.apply(this, args)
  }
  Tray.prototype.e2eKept = true
}

module.exports = function tray(h) {
  async function click() {
    const icon = await h.poll(() => trays.find((item) => !item.isDestroyed()), 'the menu-bar icon')
    icon.emit('click')
  }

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
