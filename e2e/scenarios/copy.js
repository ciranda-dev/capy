// Copying is easy: a right-click gives the system's own menu (Electron's `context-menu` on the
// window's webContents, a native Menu): Copy on the text selected, Cut, Paste and Select all in a
// field, Copy link on a link, Copy image on a photo. A message's More menu, and a right-click on
// the message, get "Copy text" (the message's own text, without the quote it answers) and "Copy
// image". The things people copy have a Copy button of their own, that turns into a check for a
// moment: the keys and the IP in Settings → Network. Every text worth copying can be selected: the
// message is.
const path = require('path')
const { clipboard } = require('electron')
const settingsOf = require('../lib/settings')

const APP = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
const ROOM = (h) => `Copy ${h.tag}`
const MESSAGE = (h) => `The launch code is ${h.tag} ready`

module.exports = {
  order: 13,
  plan: [['ana', 'bruno']],
  timeout: 300000,
  speech: false,
  roles: {
    async ana(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.sendMessage(MESSAGE(h))
      await h.expectMessage(`Got it ${h.tag}`, 120000)
      await h.focus()

      // A right-click on the message: the system's menu, with "Copy text" in it
      trackMenus()
      const before = contextMenu().lastMenu()
      await h.focus() // the clipboard and the system's menu are the front window's
      await rightClick(h, MESSAGE(h))
      const text = await pickItem(h, 'Copy text', before)
      h.check(!!text, 'the right-click menu has "Copy text"')
      await choose(h, text)
      const copied = await h.poll(
        async () => ((await clipboard.readText()) === MESSAGE(h) ? MESSAGE(h) : null),
        'the message on the clipboard',
        15000
      )
      h.check(copied === MESSAGE(h), 'the clipboard has the message')

      // Part of the message selected: the menu's "Copy" takes the selection
      await h.js((wanted) => {
        const bubble = [...document.querySelectorAll('.bubble')].find((one) =>
          one.textContent.includes(wanted)
        )
        const line = bubble.querySelector('.bubble__text')
        const range = document.createRange()
        range.setStart(line.firstChild, 0)
        range.setEnd(line.firstChild, 4)
        const selection = window.getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
      }, MESSAGE(h))
      const beforeCopy = contextMenu().lastMenu()
      await h.focus()
      await rightClick(h, MESSAGE(h))
      const copy = await pickItem(h, 'Copy', beforeCopy)
      h.check(!!copy, 'the menu has "Copy" on the text selected')
      await choose(h, copy)
      const selection = await h.poll(
        async () => ((await clipboard.readText()) === 'The ' ? 'The ' : null),
        'the selection on the clipboard',
        15000
      )
      h.check(selection === 'The ', 'the clipboard has the selection')

      // The message's own menu: "Copy text" there too
      await h.focus()
      await openMore(h, MESSAGE(h))
      const labels = await h.js(() =>
        [...document.querySelectorAll('.menu__label')].map((el) => el.textContent.trim())
      )
      h.check(labels.includes('Copy text'), 'the More menu has "Copy text"')
      await clipboard.writeText('')
      await h.click('Copy text')
      const fromMenu = await h.poll(
        async () => ((await clipboard.readText()) === MESSAGE(h) ? MESSAGE(h) : null),
        'the message on the clipboard, from the menu',
        15000
      )
      h.check(fromMenu === MESSAGE(h), 'the clipboard has the message')

      // Settings → Network: the key on the clipboard, in one click
      const settings = settingsOf(h)
      await settings.open('Network')
      await h.focus()
      await clipboard.writeText('')
      await h.click('Copy Public key', { within: '.net-panel' })
      const key = await h.poll(
        async () => {
          const text = await clipboard.readText()
          return text.length > 32 ? text : null
        },
        'the public key on the clipboard',
        15000
      )
      h.check(/^[0-9a-f]+$/.test(key), 'the clipboard has the public key')
      await settings.close()
    },

    async bruno(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      await h.sendMessage(`Got it ${h.tag}`)
      await h.expectMessage(MESSAGE(h), 120000)
    }
  }
}

// The menu main showed for the last right-click, once it is on screen, and the item with this
// label in it
function pickItem(h, label, before) {
  return h.poll(
    () => {
      const menu = contextMenu().lastMenu()
      if (!menu || menu === before || !menu.e2eShown) return null
      const item = menu.items.find((one) => one.label === label)
      return item ? { menu, item } : null
    },
    `the menu with "${label}" on screen`,
    20000
  )
}

// The item done as the system's click does it, and the menu off the screen after it (a menu
// left up holds the app's quit)
async function choose(h, { menu, item }) {
  item.click()
  await h.poll(() => menu.e2eClosed, `the menu closed after "${item.label}"`, 10000)
}

// Whether each menu main pops up from now on is on screen: Electron's 'menu-will-show' and
// 'menu-will-close' (Menu.prototype.popup wrapped; the app's own path is unchanged). The menu
// shows a moment after popup() returns, and an item clicked before that leaves it up
function trackMenus() {
  const { Menu } = require('electron')
  if (Menu.prototype.popup.e2e) return
  const popup = Menu.prototype.popup
  Menu.prototype.popup = function (...args) {
    this.e2eShown = false
    this.e2eClosed = false
    this.once('menu-will-show', () => (this.e2eShown = true))
    this.once('menu-will-close', () => (this.e2eClosed = true))
    return popup.apply(this, args)
  }
  Menu.prototype.popup.e2e = true
}

// A right-click on the message with this text
async function rightClick(h, text) {
  await h.js((wanted) => {
    const bubble = [...document.querySelectorAll('.bubble')].find((one) =>
      one.textContent.includes(wanted)
    )
    if (!bubble) return false
    bubble.dispatchEvent(
      new window.MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 60,
        clientY: 60
      })
    )
    return true
  }, text)
}

// The message's own menu (the hover toolbar's last button)
async function openMore(h, text) {
  await h.until(
    (wanted) => {
      const bubble = [...document.querySelectorAll('#pane-chat .bubble')].find((one) =>
        one.textContent.includes(wanted)
      )
      if (!bubble) return false
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      const more = document.querySelector(
        '#pane-chat .bubble-actions:not([hidden]) [aria-label="More"]'
      )
      if (!more || more.hidden) return false
      more.click()
      return true
    },
    `the More button on "${text}"`,
    { args: [text] }
  )
}

// The app's own right-click menu (electron/contextmenu.js), in the main process
function contextMenu() {
  return require(path.join(APP, 'electron', 'contextmenu.js'))
}
