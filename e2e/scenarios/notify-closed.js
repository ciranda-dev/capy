const { app, BrowserWindow, Notification } = require('electron')

const ONE = (h) => `Asked ${h.tag}`
const TWO = (h) => `Last ${h.tag}`
const REPLY = 'Replied from the notification'

module.exports = {
  order: 65,
  plan: [['a']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      if (process.platform !== 'darwin') {
        h.check(true, 'only macOS keeps running with its window closed')
        return
      }
      const shown = []
      const show = Notification.prototype.show
      Notification.prototype.show = function () {
        shown.push(this)
        return show.call(this)
      }

      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ONE(h))
      await h.createRoom(TWO(h))
      const roomId = await h.js(
        (name) =>
          [...document.querySelectorAll('#sidebar button.room-row')].find(
            (el) => el.querySelector('.room-row__name')?.textContent.trim() === name
          )?.dataset.room,
        ONE(h)
      )
      h.check(typeof roomId === 'string', 'the room asked for has an id')

      const click = await notifyThenClose(h, h.win, shown, roomId)
      click.emit('click')
      let win = await h.poll(mainWindow, 'the click opens a window')
      let page = pageOf(h, win)
      await page.until(
        (want) =>
          document.querySelector('#pane-chat .chat-header__name')?.textContent.trim() === want,
        'the window opens on the room of the notification',
        60000,
        ONE(h)
      )
      h.check(true, 'a click with the window closed opens its room, not the last one')

      const reply = await notifyThenClose(h, win, shown, roomId)
      reply.emit('reply', {}, REPLY)
      win = await h.poll(mainWindow, 'the reply opens a window to send it from')
      page = pageOf(h, win)
      await page.until(
        (want) => {
          const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
            (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
          )
          row?.click()
          return !!row
        },
        'the room in the new window',
        60000,
        ONE(h)
      )
      await page.until(
        (text) =>
          [...document.querySelectorAll('#pane-chat ol.messages .bubble__text')].some(
            (el) => el.textContent.trim() === text
          ),
        'the reply lands in its room',
        60000,
        REPLY
      )
      h.check(true, 'a reply with the window closed is sent')
    }
  }
}

async function notifyThenClose(h, win, shown, roomId) {
  const before = shown.length
  const packaged = Object.getOwnPropertyDescriptor(app, 'isPackaged')
  Object.defineProperty(app, 'isPackaged', { value: true, configurable: true })
  try {
    await win.webContents.executeJavaScript(
      `window.bridge.notify({ roomId: ${JSON.stringify(roomId)}, title: 'Bo', body: 'Lunch?' }), true`
    )
    await h.poll(() => shown.length > before, 'a notification')
  } finally {
    if (packaged) Object.defineProperty(app, 'isPackaged', packaged)
    else delete app.isPackaged
  }
  const closed = new Promise((resolve) => win.once('closed', resolve))
  win.close()
  await closed
  h.check(!mainWindow(), 'the window closed and the app goes on')
  return shown.at(-1)
}

function pageOf(h, win) {
  const js = (fn, ...args) =>
    win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`, true)
  return {
    until: (fn, what, ms, ...args) => h.poll(() => js(fn, ...args).catch(() => false), what, ms)
  }
}

function mainWindow() {
  return BrowserWindow.getAllWindows().find(
    (win) =>
      !win.isDestroyed() &&
      win.webContents.getURL().endsWith('/renderer/index.html') &&
      !win.webContents.isLoading()
  )
}
