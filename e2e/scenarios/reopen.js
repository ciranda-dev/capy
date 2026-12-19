// The window opened again (macOS): closing Capy's window keeps the app and its worker running
// (the menu bar's capybara stays), and Open Capy (the File menu, ⌘O) makes a new window. The new
// window finds the worker already up, which won't say hello or who uses the device again on its
// own: the window asks ('attach'), so it gets past the capybara's puddle with the same person
// signed in, the room and its message are there, and a message sent from it lands. View → Reload
// (a new page on the same worker) comes back the same way
const { BrowserWindow, Menu } = require('electron')

const ROOM = (h) => `Reopen ${h.tag}`
const BEFORE = 'Before closing the window'
const AFTER = 'From the window opened again'

module.exports = {
  order: 64,
  plan: [['a']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.sendMessage(BEFORE)

      const closed = new Promise((resolve) => h.win.once('closed', resolve))
      h.win.close()
      await closed
      h.check(!mainWindow(), 'the window closed and the app goes on')

      itemOf(Menu.getApplicationMenu(), 'Open Capy').click()
      const win = await h.poll(mainWindow, 'Open Capy makes a new window')
      const js = (fn, ...args) =>
        win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`, true)
      const until = (fn, what, ms = 30000, ...args) =>
        h.poll(() => js(fn, ...args).catch(() => false), what, ms)

      await until(
        () => document.getElementById('splash')?.classList.contains('splash--hidden'),
        'the new window gets past the splash'
      )
      h.check(true, 'the new window gets past the splash')
      await until(
        (want) => document.querySelector('.side__me-name')?.textContent.trim() === want,
        'the same person signed in',
        30000,
        `Ana ${h.tag}`
      )
      h.check(true, 'the same person is signed in')

      await until(
        (want) => {
          const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
            (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
          )
          row?.click()
          return !!row
        },
        'the room in the sidebar',
        30000,
        ROOM(h)
      )
      h.check(true, 'the room is in the new window')
      const has = (text) =>
        [...document.querySelectorAll('#pane-chat ol.messages .bubble__text')].some(
          (el) => el.textContent.trim() === text
        )
      await until(has, `the message "${BEFORE}" shows`, 30000, BEFORE)
      h.check(true, `the message "${BEFORE}" shows`)

      await js((text) => {
        const input = document.querySelector('#pane-chat form.composer textarea.composer__input')
        input.value = text
        input.dispatchEvent(new Event('input', { bubbles: true }))
        document.querySelector('#pane-chat form.composer').requestSubmit()
      }, AFTER)
      await until(has, `the message "${AFTER}" lands`, 30000, AFTER)
      h.check(true, `a message sent from the new window lands`)

      // View → Reload: a new page in the same window, on the same running worker
      win.webContents.reload()
      await h.poll(() => !win.webContents.isLoading(), 'the page loads again')
      await until(
        () => document.getElementById('splash')?.classList.contains('splash--hidden'),
        'the reloaded page gets past the splash'
      )
      await until(
        (want) => {
          const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
            (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
          )
          row?.click()
          return !!row
        },
        'the room after a reload',
        30000,
        ROOM(h)
      )
      await until(has, `the message "${AFTER}" after a reload`, 30000, AFTER)
      h.check(true, 'after View → Reload the room and its messages are back')
    }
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

function itemOf(menu, label) {
  for (const item of menu.items) {
    if (item.label === label) return item
    const found = item.submenu && itemOf(item.submenu, label)
    if (found) return found
  }
  return null
}
