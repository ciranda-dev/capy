// Secure rooms, three apps. ana creates a secure room (the dialog's defaults: 2 people, erased when
// the call ends): its header says "Secure · ephemeral · 2 max", every window is content protected,
// its row has a shield and its composer takes text only. bruno joins; messages go both ways and
// none is on disk in the clear. bruno's notification of a message says neither who nor what. carla,
// with the invite leaked to her, is told "This room is full", and nothing of the room reaches her
// disk. Nothing of the room leaves it either: no copy by the keyboard, by the Edit menu, by a
// right-click or by a drag, and the message's own menu has nothing to copy. In the call the lobby
// has no transcript switch and no safety codes; the call has no canvas, screen share, transcript or
// captions, and voice goes through. ana ends the call, which erases the room: both apps say "This
// room was erased", it leaves the list and the sidebar, protection goes off, its directory goes
// from disk and its name from every file. Restarted, neither app brings it back.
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
      // Alone in it, the call can't start (it would erase the room when it ends): the button says
      // why, and goes live once bruno is here (below)
      await callWaits(h)
      await h.shareInvite(ROOM(h))

      await h.expectMessage(FROM_BRUNO(h), 180000)
      await h.sendMessage(FROM_ANA(h))
      nothingInTheClear(h, [FROM_ANA(h), FROM_BRUNO(h)])
      await nothingLeaves(h, [FROM_BRUNO(h), FROM_ANA(h)])

      // bruno's window goes to the back: the next message notifies there
      await h.untilFile('bruno-away')
      await h.sendMessage(SECRET(h))
      await h.untilFile('bruno-notified', 60000)

      // The call: the lobby (no safety code, no transcript switch), then in the call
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

      // ana ends the call: that erases the room for everyone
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

      // A message while this window is in the back notifies, saying nothing of who or what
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

      // The call: the same lobby, nothing in it to verify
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

    // The invite leaked: the room is full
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

// The + menu's secure room: its dialog's defaults, then created and open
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
  // up to 16, and past 8 it says an older Capy is refused; at 2 that line keeps its place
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

// What a secure room shows while it's open: its label, the protection, the shield, the
// text-only composer, and its directory on disk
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

// A secure room's lobby: its Join, and neither a transcript switch nor a safety code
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

// Alone in a secure room: the Call pill is quiet, not just greyed. It says why in its title and its
// description for screen readers, a click opens no lobby, and the camera item of its caret is as
// quiet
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

// In the call: none of what a secure room doesn't keep, and the other's voice arrives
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
  // The call's More holds only the devices (and the owner's end): no captions, nothing to copy,
  // export or share (R11)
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

// The room was erased on this device: what each place shows, and the disk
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

// After a restart, the room doesn't come back
async function notBack(h) {
  h.check((await h.booted()) === 'main', 'opens signed in')
  await h.waitMessage('rooms', () => true, 60000, 'the rooms list')
  await h.sleep(3000) // the list as it settles after boot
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

// No secure room's directory is left, and the room's name is in no file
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

// The messages are in no file in the clear, while the room is open
function nothingInTheClear(h, texts) {
  const found = kit.findOnDisk(h.storage, texts)
  h.check(
    found.length === 0,
    'no message is on disk in the clear' + (found.length ? ': ' + where(h, found) : '')
  )
}

// nothing leaves a secure room: no copy by the keyboard, by the Edit menu, by a right-click or by a
// drag; the message's own menu has nothing to copy; and the clipboard still holds what it held
async function nothingLeaves(h, texts) {
  const before = 'Capy keeps this to itself'
  await clipboard.writeText(before)
  await h.focus()

  // ⌘C on a selected message
  await selectMessage(h, texts[0])
  h.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'c', modifiers: ['meta'] })
  h.win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'c', modifiers: ['meta'] })
  await h.sleep(600)
  h.check((await clipboard.readText()) === before, '⌘C copies nothing out of the room')

  // Edit → Copy
  const copy = editItem('copy')
  h.check(!!copy && copy.enabled === false, "the Edit menu's Copy is off")
  if (copy) copy.click()
  await h.sleep(300)
  h.check((await clipboard.readText()) === before, 'Edit → Copy copies nothing out of the room')

  // A right-click: no menu at all
  const shown = contextMenu().shownCount()
  await rightClick(h, texts[0])
  await h.sleep(600)
  h.check(contextMenu().shownCount() === shown, 'a right-click gives no menu')

  // What the page asks of the main process, by the bridge: its menu and its clipboard say no
  // (the page's own checks are not all there is: main answers for itself)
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

  // A right-click that Chromium itself reports to the main process: no menu either
  contextMenuEvent(h)
  await h.sleep(300)
  h.check(contextMenu().shownCount() === shown, "the window's own context-menu event gives none")

  // A Copy button, made now: it isn't drawn, and a click on it copies nothing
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

  // A drag out of the room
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

  // The message's own menu: nothing to copy in it
  await openMore(h, texts[0])
  const labels = await h.js(() =>
    [...document.querySelectorAll('.menu__label')].map((el) => el.textContent.trim())
  )
  h.check(
    !labels.includes('Copy text') && !labels.includes('Copy image'),
    'the message menu has nothing to copy'
  )
  await h.key('body', 'Escape')

  // And the clipboard still holds what it held
  h.check((await clipboard.readText()) === before, 'the clipboard still holds what it had')
}

// The message with this text, selected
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

// The Edit menu's item with this role, in the app's own menu bar
function editItem(role) {
  const edit = Menu.getApplicationMenu()?.items.find((item) => item.label === 'Edit')
  return edit?.submenu?.items.find((item) => item.role === role)
}

// Chromium's own report of a right-click on selected text, as the main window's webContents
// emits it
function contextMenuEvent(h) {
  h.win.webContents.emit('context-menu', {}, { selectionText: 'the room', isEditable: false })
}

// The app's own right-click menu (electron/contextmenu.js), in the main process
function contextMenu() {
  return require(path.join(APP, 'electron', 'contextmenu.js'))
}

// The refused one: no room directory, and neither the room's name nor its invite on disk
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

// Whether electron/secure.js protects the windows: Electron 40 keeps isContentProtected()
// true once it was set, so "off" is read from Capy's own module (the same one main loaded)
function protecting() {
  return require(path.join(APP, 'electron', 'secure.js')).isProtecting()
}

// What the window asks main to show as notifications (dev builds show none themselves)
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
