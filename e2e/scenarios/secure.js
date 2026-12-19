const fs = require('fs')
const path = require('path')
const { clipboard, Menu } = require('electron')
const kit = require('../lib/kit')

const ROOM = (h) => `Vault ${h.tag}`
const FROM_ANA = (h) => `The launch code is ${h.tag} ana-7731`
const FROM_BRUNO = (h) => `Got it, ${h.tag} bruno-4410`
const SECRET = (h) => `Only for Bruno ${h.tag} 5521`
const LABEL = 'Secure · ephemeral · 2 max'
const NOTIFIED = { title: 'Capy', body: 'New message in a secure room' }
const APP = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
const COMPOSER = '#pane-chat form.composer'

module.exports = {
  order: 60,
  plan: [
    ['ana', 'bruno', 'carla'],
    ['ana-again', 'bruno-again', 'carla-again']
  ],
  timeout: 420000,
  speech: { ana: 'ana', bruno: 'bruno' },
  roles: {
    async ana(h) {
      await h.signUp(`Ana ${h.tag}`)
      await createSecure(h, ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      await secureRoomShows(h, roomId)
      await callWaits(h)
      await h.shareInvite(ROOM(h))

      await h.expectMessage(FROM_BRUNO(h), 180000)
      await h.sendMessage(FROM_ANA(h))
      nothingInTheClear(h, [FROM_ANA(h), FROM_BRUNO(h)])
      await nothingLeaves(h, [FROM_BRUNO(h), FROM_ANA(h)])

      await h.untilFile('bruno-away')
      await h.sendMessage(SECRET(h))
      await h.untilFile('bruno-notified', 60000)

      await h.untilFile('carla-refused', 240000)
      await h.expect(
        () => {
          const call = document.querySelector('#pane-chat .chat-header__call')
          return (
            !!call &&
            !call.hasAttribute('aria-disabled') &&
            !call.hasAttribute('aria-describedby') &&
            call.title === 'Start voice call' &&
            !document.querySelector('.call-pill.is-waiting')
          )
        },
        'the call button live now that bruno is online',
        120000
      )
      await h.click('Start voice call', { within: '#pane-chat .chat-header' })
      await secureLobby(h)
      await h.clickSelector('.lobby__join')
      await inSecureCall(h)
      await h.untilFile('bruno-heard', 120000)

      await h.clickSelector('#pane-call .call__leave')
      await h.click('End call and erase the room', { within: '.menu' })
      await erased(h, roomId)
      h.signal('ana-erased')
      await h.untilFile('bruno-erased', 120000)
    },

    async bruno(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      const roomId = await kit.roomIdOf(h, ROOM(h))
      await secureRoomShows(h, roomId)
      const entry = kit.latest(h, 'rooms').rooms.find((room) => room.id === roomId)
      h.check(
        entry.secure && entry.invite === null,
        'no invite to share here: only its owner has it'
      )
      await h.sendMessage(FROM_BRUNO(h))
      await h.expectMessage(FROM_ANA(h), 120000)
      h.signal('bruno-joined')
      nothingInTheClear(h, [FROM_ANA(h), FROM_BRUNO(h)])

      const notes = watchNotifications()
      await h.js(() => {
        window.capyHasFocus = window.Document.prototype.hasFocus
        window.Document.prototype.hasFocus = () => false
        window.dispatchEvent(new Event('blur'))
      })
      h.signal('bruno-away')
      const note = await h.poll(() => notes.list[0], 'the notification of the secret', 60000)
      notes.stop()
      h.check(
        note.title === NOTIFIED.title && note.body === NOTIFIED.body,
        'the notification hides who and what: ' +
          JSON.stringify({ title: note.title, body: note.body })
      )
      const said = JSON.stringify(note)
      h.check(
        !said.includes(SECRET(h)) && !said.includes(ROOM(h)) && !said.includes('Ana'),
        'nor the room, the sender or the text anywhere in it'
      )
      await h.js(() => {
        window.Document.prototype.hasFocus = window.capyHasFocus
      })
      await h.focus()
      await h.expectMessage(SECRET(h))
      h.signal('bruno-notified')

      await h.until(
        () => {
          const join = document.querySelector('#pane-chat .join-call')
          if (!join || join.hidden) return false
          join.click()
          return true
        },
        "the header's Join call",
        120000
      )
      await secureLobby(h)
      await h.clickSelector('.lobby__join')
      await inSecureCall(h)
      h.signal('bruno-heard')

      await erased(h, roomId)
      h.signal('bruno-erased')
    },

    async carla(h) {
      await h.signUp(`Carla ${h.tag}`, { look: 3 })
      const invite = await h.untilFile('invite', 180000)
      await h.untilFile('bruno-joined', 240000)
      await h.newRoomMenu('Join a room')
      await h.type('#join-invite', invite.trim())
      await h.clickSelector('.modal-dialog button[type=submit]')
      await h.waitMessage(
        'error',
        (m) => m.request === 'join-room' && m.message === 'This room is full',
        180000,
        'the room to refuse the join'
      )
      h.check(true, 'the worker says "This room is full"')
      await h.expect(
        () => /This room is full/.test(document.querySelector('.modal-dialog')?.textContent),
        'the join dialog says "This room is full"'
      )
      h.check(!(await roomListed(h, ROOM(h))), 'nothing joined')
      nothingOnCarla(h, invite)
      h.signal('carla-refused')
    },

    async 'ana-again'(h) {
      await notBack(h)
    },
    async 'bruno-again'(h) {
      await notBack(h)
    },
    async 'carla-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      nothingOnCarla(h, (await h.untilFile('invite')).trim())
    }
  }
}

async function createSecure(h, name) {
  await h.newRoomMenu('Create a secure room')
  const defaults = await h.until(() => {
    const capacity = document.getElementById('create-capacity')
    const hint = document.querySelector('.create__secure .input-hint:not(.create__older)')
    const older = document.querySelector('.create__secure .create__older')
    const pick = document.querySelector('#create-erase-end, #create-erase-after')
    return (
      capacity &&
      hint &&
      older && {
        capacity: capacity.value,
        hint: hint.textContent,
        pick: !!pick,
        older: window.getComputedStyle(older).visibility
      }
    )
  }, 'the secure room dialog')
  h.check(defaults.capacity === '2', 'the dialog says 2 people')
  h.check(defaults.older === 'hidden', 'at 2, the line about more than 8 keeps its place, unseen')
  h.check(
    defaults.hint.includes('erases it as soon as it hears that its call ended') && !defaults.pick,
    'and that it is erased when the call ends, with nothing to pick'
  )
  await h.type('#create-name', name)
  await h.clickSelector('.modal-dialog button[type=submit].btn--primary')
  await h.roomOpen(name)
  h.check(true, `created the secure room ${name}`)
}

async function secureRoomShows(h, roomId) {
  await h.expect(
    (label) =>
      document.querySelector('#pane-chat .chat-header__meta .secure-badge')?.textContent.trim() ===
      label,
    `the header says "${LABEL}"`,
    { args: [LABEL] }
  )
  await h.poll(() => h.win.isContentProtected(), 'content protection')
  h.check(protecting() === true, 'every window is content protected')
  await h.expect(
    (name) =>
      [...document.querySelectorAll('#sidebar button.room-row')].some(
        (row) =>
          row.querySelector('.room-row__name')?.textContent.trim() === name &&
          row.querySelector('.room-row__shield')
      ),
    'a shield shows on its row',
    { args: [ROOM(h)] }
  )
  const composer = await h.js((form) => {
    const root = document.querySelector(form)
    const shown = (el) => !!el && !el.hidden && el.getClientRects().length > 0
    return {
      text: shown(root.querySelector('textarea.composer__input')),
      attach: shown(root.querySelector('button[aria-label="Attach"]')),
      gif: [...document.querySelectorAll('#pane-chat .picker__tab--gifs')].some((el) => !el.hidden),
      video: shown(root.querySelector('.composer__video'))
    }
  }, COMPOSER)
  h.check(
    composer.text && !composer.attach && !composer.gif && !composer.video,
    'the composer is text only: no attach, no GIF, no video'
  )
  h.check(fs.existsSync(roomDir(h, roomId)), 'its store has a directory of its own')
}

async function secureLobby(h) {
  await h.until(() => document.querySelector('.lobby__join'), 'the lobby', 60000)
  const lobby = await h.js(() => {
    const side = document.querySelector('.lobby__side')
    return {
      transcribe: !!document.querySelector('.lobby__transcribe'),
      safety: !!document.querySelector('.lobby__safety, .lobby__code'),
      text: /safety code|verified/i.test(side?.textContent || '')
    }
  })
  h.check(!lobby.transcribe, 'the lobby has no transcript switch')
  h.check(!lobby.safety && !lobby.text, 'and no safety code to read aloud')
}

async function callWaits(h) {
  const why = 'Start the call when someone else is here'
  await h.expect(
    (reason) => {
      const call = document.querySelector('#pane-chat .chat-header__call')
      const note = document.getElementById('call-pill-why')
      return (
        !!call &&
        call.getAttribute('aria-disabled') === 'true' &&
        call.title === reason &&
        call.getAttribute('aria-describedby') === 'call-pill-why' &&
        note?.textContent === reason &&
        !!document.querySelector('.call-pill.is-waiting')
      )
    },
    'the call button waits with its reason as title and description',
    { args: [why] }
  )
  await h.clickSelector('#pane-chat .chat-header__call')
  await h.clickSelector('#pane-chat .call-pill__more')
  await h.expect(
    (reason) => {
      const item = document.querySelector('.menu .call-pill__video')
      return item?.getAttribute('aria-disabled') === 'true' && item.title === reason
    },
    'the camera item of its caret waits too',
    { args: [why] }
  )
  await h.clickSelector('.menu .call-pill__video')
  await h.js(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })))
  await h.sleep(800)
  await h.expect(
    () =>
      !document.querySelector('.lobby') && document.getElementById('pane')?.dataset.pane !== 'call',
    'neither click opened a lobby'
  )
}

async function inSecureCall(h) {
  const call = await h.until(
    () => {
      const root = document.getElementById('pane-call')
      const controls = root?.querySelector('.call__controls')
      if (!controls || !controls.querySelector('.call__leave')) return null
      return {
        share: !!controls.querySelector('.call__share'),
        marks: !!controls.querySelector('.call__mark'),
        tabs: [...root.querySelectorAll('[data-panel-tab]')].map((el) => el.dataset.panelTab)
      }
    },
    'the call',
    60000
  )
  h.check(!call.share && !call.marks, 'no Share (canvas, screen, PDF) and no marks in the bar')
  await h.clickSelector('#pane-call .call__overflow')
  const more = await h.until(() => {
    const menu = document.querySelector('.menu')
    return menu && [...menu.querySelectorAll('.menu__item')].map((el) => el.textContent.trim())
  }, "the call's More menu")
  await h.js(() =>
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  )
  h.check(
    !more.some((label) => /caption|copy|export|share|record|save/i.test(label)),
    `the call's More has no captions, copy, export or share (${more.join(', ')})`
  )
  h.check(
    !call.tabs.includes('transcript') && call.tabs.includes('messages'),
    `no transcript tab (${call.tabs.join(', ')})`
  )
  const start = h.worker.counts.audio || 0
  await h.poll(() => (h.worker.counts.audio || 0) - start >= 50, 'voice frames', 90000)
  h.check(true, 'voice frames arrive')
}

async function erased(h, roomId) {
  await h.waitMessage('room-erased', (m) => m.roomId === roomId, 120000, 'the room to be erased')
  await h.expect(
    () => {
      const pane = document.getElementById('pane-chat')
      const title = document.getElementById('erased-title')
      return (
        pane?.dataset.state === 'erased' &&
        title?.textContent.trim() === 'This room was erased' &&
        title.getClientRects().length > 0
      )
    },
    'it says "This room was erased"',
    60000
  )
  await h.poll(() => {
    const rooms = kit.latest(h, 'rooms')?.rooms || []
    return !rooms.some((room) => room.id === roomId)
  }, 'the room to leave the list')
  h.check(true, "it's gone from the list")
  await h.expect(
    (name) =>
      ![...document.querySelectorAll('#sidebar .room-row__name')].some(
        (el) => el.textContent.trim() === name
      ),
    'and from the sidebar',
    { args: [ROOM(h)] }
  )
  await h.poll(() => protecting() === false, 'protection to go off')
  h.check(true, 'protection is off')
  await h.poll(() => !fs.existsSync(roomDir(h, roomId)), 'its directory to go', 30000)
  h.check(true, 'its directory is gone from disk')
  noTrace(h)
}

async function notBack(h) {
  h.check((await h.booted()) === 'main', 'opens signed in')
  await h.waitMessage('rooms', () => true, 60000, 'the rooms list')
  await h.sleep(3000)
  h.check(!(await roomListed(h, ROOM(h))), 'the room did not come back')
  const sidebar = await h.js(
    (name) =>
      [...document.querySelectorAll('#sidebar .room-row__name')].some(
        (el) => el.textContent.trim() === name
      ),
    ROOM(h)
  )
  h.check(!sidebar, 'nor in the sidebar')
  noTrace(h)
}

function noTrace(h) {
  const dir = path.join(h.storage, 'app-storage', 'secure-rooms')
  const left = fs.existsSync(dir) ? fs.readdirSync(dir) : []
  h.check(left.length === 0, 'no secure room directory is left' + (left.length ? ': ' + left : ''))
  const found = kit.findOnDisk(h.storage, [ROOM(h)])
  h.check(
    found.length === 0,
    'its name is in no file of the storage' + (found.length ? ': ' + where(h, found) : '')
  )
}

function nothingInTheClear(h, texts) {
  const found = kit.findOnDisk(h.storage, texts)
  h.check(
    found.length === 0,
    'no message is on disk in the clear' + (found.length ? ': ' + where(h, found) : '')
  )
}

async function nothingLeaves(h, texts) {
  const before = 'Capy keeps this to itself'
  await clipboard.writeText(before)
  await h.focus()

  await selectMessage(h, texts[0])
  h.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'c', modifiers: ['meta'] })
  h.win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'c', modifiers: ['meta'] })
  await h.sleep(600)
  h.check((await clipboard.readText()) === before, '⌘C copies nothing out of the room')

  const copy = editItem('copy')
  h.check(!!copy && copy.enabled === false, "the Edit menu's Copy is off")
  if (copy) copy.click()
  await h.sleep(300)
  h.check((await clipboard.readText()) === before, 'Edit → Copy copies nothing out of the room')

  const shown = contextMenu().shownCount()
  await rightClick(h, texts[0])
  await h.sleep(600)
  h.check(contextMenu().shownCount() === shown, 'a right-click gives no menu')

  const asked = await h.js(async () => {
    const menu = await window.bridge.showContextMenu({
      items: [{ id: 'copy-text', label: 'Copy text', value: 'the room' }]
    })
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const image = await window.bridge.writeImage(png)
    return { menu, image }
  })
  h.check(asked.menu === false, 'main shows no menu when the page asks for one')
  h.check(
    contextMenu().shownCount() === shown && asked.image === false,
    'main puts no picture on the clipboard when the page asks'
  )
  await h.sleep(300)
  h.check(
    !(await clipboard.has('image/png')) && (await clipboard.readText()) === before,
    'and the clipboard still holds what it had'
  )

  contextMenuEvent(h)
  await h.sleep(300)
  h.check(contextMenu().shownCount() === shown, "the window's own context-menu event gives none")

  const drawn = await h.js(async () => {
    const { copyButton } = await import('./js/copy.js')
    const one = copyButton(() => 'the room')
    document.body.append(one)
    const visible = window.getComputedStyle(one).display !== 'none'
    one.click()
    await new Promise((resolve) => setTimeout(resolve, 300))
    one.remove()
    return visible
  })
  h.check(drawn === false, 'a Copy button is not drawn')
  h.check((await clipboard.readText()) === before, 'and pressing it copies nothing')

  const dragged = await h.js((wanted) => {
    const bubble = [...document.querySelectorAll('.bubble')].find((one) =>
      one.textContent.includes(wanted)
    )
    if (!bubble) return null
    const event = new window.DragEvent('dragstart', { bubbles: true, cancelable: true })
    bubble.dispatchEvent(event)
    return event.defaultPrevented
  }, texts[0])
  h.check(dragged === true, 'a drag out of the room is blocked')

  await openMore(h, texts[0])
  const labels = await h.js(() =>
    [...document.querySelectorAll('.menu__label')].map((el) => el.textContent.trim())
  )
  h.check(
    !labels.includes('Copy text') && !labels.includes('Copy image'),
    'the message menu has nothing to copy'
  )
  await h.key('body', 'Escape')

  h.check((await clipboard.readText()) === before, 'the clipboard still holds what it had')
}

async function selectMessage(h, text) {
  await h.js((wanted) => {
    const bubble = [...document.querySelectorAll('.bubble')].find((one) =>
      one.textContent.includes(wanted)
    )
    if (!bubble) return false
    const line = bubble.querySelector('.bubble__text') || bubble
    const range = document.createRange()
    range.selectNodeContents(line)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    bubble.focus()
    return true
  }, text)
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

function editItem(role) {
  const edit = Menu.getApplicationMenu()?.items.find((item) => item.label === 'Edit')
  return edit?.submenu?.items.find((item) => item.role === role)
}

function contextMenuEvent(h) {
  h.win.webContents.emit('context-menu', {}, { selectionText: 'the room', isEditable: false })
}

function contextMenu() {
  return require(path.join(APP, 'electron', 'contextmenu.js'))
}

function nothingOnCarla(h, invite) {
  const dir = path.join(h.storage, 'app-storage', 'secure-rooms')
  const left = fs.existsSync(dir) ? fs.readdirSync(dir) : []
  h.check(left.length === 0, 'no secure room directory on her disk')
  const found = kit.findOnDisk(h.storage, [ROOM(h), invite])
  h.check(
    found.length === 0,
    'nothing of the room is on her disk' + (found.length ? ': ' + where(h, found) : '')
  )
}

async function roomListed(h, name) {
  const answer = await kit.latest(h, 'rooms')
  return !!answer?.rooms.some((room) => room.name === name)
}

function roomDir(h, roomId) {
  return path.join(h.storage, 'app-storage', 'secure-rooms', roomId)
}

function protecting() {
  return require(path.join(APP, 'electron', 'secure.js')).isProtecting()
}

function watchNotifications() {
  const { ipcMain } = require('electron')
  const list = []
  const onNotify = (evt, options) => list.push(options)
  ipcMain.on('app:notify', onNotify)
  return { list, stop: () => ipcMain.off('app:notify', onNotify) }
}

function where(h, found) {
  return found.map((f) => path.relative(h.storage, f.file) + ` (${f.needle})`).join(', ')
}
