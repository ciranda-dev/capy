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

      trackMenus()
      const before = contextMenu().lastMenu()
      await h.focus()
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

async function choose(h, { menu, item }) {
  item.click()
  await h.poll(() => menu.e2eClosed, `the menu closed after "${item.label}"`, 10000)
}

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

function contextMenu() {
  return require(path.join(APP, 'electron', 'contextmenu.js'))
}
