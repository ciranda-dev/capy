const path = require('path')
const { BrowserWindow } = require('electron')

function clickSwitch(name) {
  const button = [...document.querySelectorAll('.set-main [role="switch"]')].find(
    (el) => el.getAttribute('aria-label') === name
  )
  button.click()
}
const APP = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
const keep = require(path.join(APP, 'electron', 'keep'))
const shell = require(path.join(APP, 'electron', 'shell'))
const throttle = require(path.join(APP, 'electron', 'throttle'))

const TICKS = `new Promise((resolve) => {
  let n = 0
  const id = setInterval(() => n++, 20)
  setTimeout(() => {
    clearInterval(id)
    resolve({ n, state: document.visibilityState })
  }, 1000)
})`

module.exports = {
  order: 66,
  plan: [['a']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await h.signUp(`Ana ${h.tag}`)

      h.check(process.platform === 'darwin', 'this run is on a Mac')
      const plain = new BrowserWindow({ show: false })
      throttle.create({ getWindow: () => plain }).watch(plain)
      h.check(
        ['close', 'show', 'focus', 'query-session-end', 'session-end'].every(
          (name) => h.win.listenerCount(name) === plain.listenerCount(name)
        ),
        'the window has no more listeners than a plain one on macOS: the tray code attached none'
      )
      plain.destroy()
      await settings.open('Notifications')
      h.check(
        await h.js(
          () =>
            ![...document.querySelectorAll('.set-main [role="switch"]')].some((el) =>
              /tray/i.test(el.getAttribute('aria-label') || '')
            )
        ),
        'macOS: no switch for the tray'
      )
      h.check(
        await h.js(() => !document.querySelector('.set-main').textContent.includes('in the tray')),
        'macOS: nothing about the tray in Notifications'
      )
      await h.shot('notifications-mac')
      await settings.close()

      const said = []
      const marks = new Set()
      const keeper = keep.create({
        platform: 'win32',
        enabled: () => shell.keepInTray(),
        tray: () => true,
        quitting: () => false,
        secureOpen: () => false,
        notify: (title, body) => said.push({ title, body }),
        text: (english) => english,
        store: { has: (key) => marks.has(key), mark: (key) => marks.add(key) }
      })
      h.check(keeper.keeps, 'the forced keeper keeps the window')
      keeper.attach(h.win)
      const win = h.win
      const feedback = () => h.worker.counts['feedback-reports'] || 0

      h.check(shell.keepInTray() === true, 'the switch is on by default')
      await win.webContents.executeJavaScript('0')

      const shown = await win.webContents.executeJavaScript(TICKS, true)
      h.log('shown page:', JSON.stringify(shown))

      win.close()
      await h.sleep(300)
      h.check(!win.isDestroyed(), 'the close button did not destroy the window')
      h.check(!win.isVisible(), 'it hid the window')
      h.check(!BrowserWindow.getAllWindows().every((item) => item.isDestroyed()), 'a window lives')
      h.check(said.length === 1, 'it said once that Capy is still running')
      h.check(
        /still running in the tray/.test(said[0].body) && /\^ arrow/.test(said[0].body),
        'and where to find the icon on Windows'
      )

      const ticks = await win.webContents.executeJavaScript(TICKS, true)
      h.log('hidden page:', JSON.stringify(ticks))
      h.check(
        shown.n >= 10 && ticks.n >= shown.n * 0.6,
        `hidden, its timers keep their pace (${ticks.n} ticks, ${shown.n} shown)`
      )
      h.check(ticks.state === 'visible', 'hidden, the page is not told to stop')
      h.check(win.webContents.getBackgroundThrottling() === false, 'its throttling is off')
      const before = feedback()
      await win.webContents.executeJavaScript(
        `window.bridge.writeWorkerIPC('/workers/main.js', JSON.stringify({ type: 'get-feedback' }))`,
        true
      )
      await h.poll(() => feedback() > before, 'the worker answers the hidden window')
      h.check(true, 'the worker answers the hidden window')

      win.show()
      await h.sleep(300)
      h.check(win.isVisible(), 'shown again')
      h.check(win.webContents.getBackgroundThrottling() === true, 'its throttling is back')
      win.close()
      await h.sleep(300)
      h.check(!win.isVisible() && !win.isDestroyed(), 'closed again, it hides again')
      h.check(said.length === 1, 'and does not say it again')
      win.show()

      await settings.open('Notifications')
      await h.js(async () => {
        const tab = await import('./js/views/settings/notifications.js')
        document
          .querySelector('.set-main > section')
          .append(tab.windowPanel({ keeps: true, tray: false }))
      })
      const label = 'Keep Capy in the tray when I close the window'
      await h.until(
        (name) =>
          [...document.querySelectorAll('.set-main [role="switch"]')].some(
            (el) => el.getAttribute('aria-label') === name
          ),
        'the switch for the tray on Windows and Linux',
        { args: [label] }
      )
      h.check(true, 'Windows and Linux: the switch for the tray is there')
      await h.until(
        () => document.querySelector('.set-main')?.textContent.includes('shows no system tray'),
        'the line that says this desktop has no tray'
      )
      h.check(true, 'on a desktop with no tray it says closing the window quits Capy')
      await h.js((name) => {
        const button = [...document.querySelectorAll('.set-main [role="switch"]')].find(
          (el) => el.getAttribute('aria-label') === name
        )
        button.scrollIntoView({ block: 'center' })
      }, label)
      await h.sleep(300)
      await h.shot('notifications-windows')

      await h.js(clickSwitch, label)
      await h.poll(() => shell.keepInTray() === false, 'main to know the switch is off')
      h.check((await settings.stored()).keepInTray === false, 'the setting is kept on this device')
      h.check(keeper.onClose() === false, 'off, the close button closes the window')
      await h.js(clickSwitch, label)
      await h.poll(() => shell.keepInTray() === true, 'main to know the switch is on again')
      h.check(keeper.onClose() === true, 'on again, the close button hides the window')
      await settings.close()
    }
  }
}
