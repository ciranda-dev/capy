// Recording a call, the window closed (CAPY 3, macOS): Ana records the call with Bruno and closes
// Capy's window, which on a Mac keeps the app and its worker in the call. The page never says
// Stop, so main tells the worker (`window-closed`), which ends the recording on the disk, and
// Bruno's Recording chip goes. Open Capy brings a window back, offered the recording. Elsewhere
// closing the window hides it or quits, so the scenario passes there with nothing to check
const fs = require('fs')
const path = require('path')
const { BrowserWindow, Menu } = require('electron')
const pair = require('../lib/pair')

const ROOM = (h) => `Record close ${h.tag}`
const MAC = process.platform === 'darwin'

module.exports = {
  order: 99,
  plan: [['a', 'b']],
  timeout: 600000,
  roles: {
    async a(h) {
      if (!MAC) return h.check(true, 'only a Mac keeps the app with its window closed')
      const call = require('../lib/calls')(h)
      await pair.host(h, ROOM(h), `Ana ${h.tag}`)
      await call.start()
      h.signal('a-in-call')
      await call.untilTiles(2, 'Bruno in the call', 120000)
      await h.click('Record the call', { within: '#pane', timeout: 60000 })
      await h.waitMessage('recording-started', () => true, 30000, 'the worker started it')
      await h.untilFile('b-sees', 120000)
      await h.sleep(3000) // a few one-second pieces on the disk

      const closed = new Promise((resolve) => h.win.once('closed', resolve))
      h.win.close()
      await closed
      const meta = await h.poll(
        () => {
          const found = metaFiles(h.storage).map((file) => JSON.parse(fs.readFileSync(file)))
          return found.length === 1 && found[0].ended ? found[0] : null
        },
        'the worker ended the recording once the window closed',
        30000
      )
      h.check(meta.ended, 'the worker ended the recording once the window closed')
      h.signal('a-closed')

      itemOf(Menu.getApplicationMenu(), 'Open Capy').click()
      const win = await h.poll(mainWindow, 'Open Capy makes a new window')
      await h.poll(
        () =>
          win.webContents
            .executeJavaScript(
              `!!document.querySelector('.toast') && [...document.querySelectorAll('.toast')].some((el) => /recording is waiting/.test(el.textContent))`,
              true
            )
            .catch(() => false),
        'the new window offers the recording',
        60000
      )
      h.check(true, 'the new window offers the recording')
      await h.untilFile('b-done', 120000)
    },
    async b(h) {
      if (!MAC) return h.check(true, 'only a Mac keeps the app with its window closed')
      const call = require('../lib/calls')(h)
      await pair.guest(h, ROOM(h), `Bruno ${h.tag}`)
      await h.untilFile('a-in-call', 240000)
      await call.joinFromHeader(60000)
      await h.expect(
        () => /is recording/.test(document.querySelector('#pane .call__recording')?.title || ''),
        'Bruno sees Ana record',
        60000
      )
      h.signal('b-sees')
      await h.untilFile('a-closed', 240000)
      await h.expect(
        () => !document.querySelector('#pane .call__recording'),
        'the chip goes once Ana closed her window',
        60000
      )
      h.signal('b-done')
    }
  }
}

// Every recording's meta.json under the storage (<storage>/…/recordings/<identity>/<id>/)
function metaFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    const file = path.join(entry.parentPath, entry.name)
    if (entry.name === 'meta.json' && file.includes(`${path.sep}recordings${path.sep}`)) {
      out.push(file)
    }
  }
  return out
}

function mainWindow() {
  return BrowserWindow.getAllWindows().find(
    (win) =>
      !win.isDestroyed() &&
      win.webContents.getURL().endsWith('/renderer/index.html') &&
      !win.webContents.isLoading()
  )
}

function itemOf(menu, label) {
  for (const item of menu.items) {
    if (item.label === label) return item
    const found = item.submenu && itemOf(item.submenu, label)
    if (found) return found
  }
  return null
}
