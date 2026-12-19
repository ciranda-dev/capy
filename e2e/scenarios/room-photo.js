// A room's picture, with the test release's stylesheet on (simple: true), as people get it. Ana
// owns the room; Bruno and Cris joined. Cris, a plain member, finds no picture in the room's menu.
// Ana's has Set a picture: the system's file dialog (DevTools intercepts it and picks a photo, as a
// person would), a preview, Save; her sidebar and header show the picture, a small WebP, and so do
// Bruno's and Cris's, with a line in the history saying Ana changed it. Ana makes Bruno an admin:
// his menu has Change picture, and the picture he picks reaches the others too
const ROOM = (h) => `Picture ${h.tag}`
const ROW = '#sidebar button.room-row'
const pair = require('../lib/pair')
const HEADER_PIC = '#pane-chat .chat-header__avatar .avatar[data-zoom]'

module.exports = {
  order: 97,
  simple: true,
  plan: [['a', 'b', 'c']],
  timeout: 480000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      const roomId = await roomIdOf(h)
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.length === 3,
        240000,
        'bruno and cris in the members list'
      )
      await h.untilFile('c-checked', 240000)

      // The room's letter, then Set a picture from its menu
      h.check(!(await h.js(hasPicture, ROW)), 'the room shows its letter at first')
      await zoomRoom(h, null) // its letter opens big, as a person's does
      await choosePicture(h, 'Set a picture', h.fixtures.file('jpeg'))
      await h.expect(
        () =>
          document
            .querySelector('.modal-dialog .room-photo__preview img.avatar__photo')
            ?.src.startsWith('data:image/webp;base64,'),
        'the preview shows the picture as the room will'
      )
      await h.expect(
        () => !!document.querySelector('.modal-dialog .room-photo__preview .avatar[data-zoom]'),
        'the preview opens big too'
      )
      await h.click('Save', { within: '.modal-dialog' })
      const rooms = await h.waitMessage(
        'rooms',
        (m) => m.rooms.some((room) => room.id === roomId && room.photo),
        60000,
        'the list with the room’s picture'
      )
      const photo = rooms.rooms.find((room) => room.id === roomId).photo
      const bytes = Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64')
      h.check(
        bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP',
        'the picture is a WebP'
      )
      h.check(bytes.byteLength <= 32 * 1024, `the picture is small (${bytes.byteLength} bytes)`)
      await seesPicture(h, photo, `Ana ${h.tag}`)
      await zoomRoom(h, photo)
      h.signal('pictured', photo)

      // Bruno, an admin, may change it
      await openCard(h, `Bruno ${h.tag}`)
      await h.click('Change role', { within: 'dialog.trust-modal--person[open]' })
      await h.click('Make admin', {
        within: 'dialog.trust-modal--person[open] .trust-person__menu'
      })
      await h.expect(
        () =>
          document.querySelector(
            'dialog.trust-modal--person[open] .trust-person__row--role .trust-person__title'
          )?.textContent === 'Admin',
        'bruno’s card says Admin'
      )
      await h.click('Close', { within: 'dialog.trust-modal' })
      h.signal('admin')
      const changed = await h.untilFile('changed', 240000)
      await seesPicture(h, changed, `Bruno ${h.tag}`)
      h.signal('a-done')
      await h.untilFile('c-done', 240000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite', 240000), ROOM(h))
      const photo = await h.untilFile('pictured', 240000)
      await seesPicture(h, photo, `Ana ${h.tag}`)
      await zoomRoom(h, photo) // a member sees it big too

      // Made an admin: his menu has Change picture, and what he picks is the room's picture
      await h.untilFile('admin', 240000)
      await h.waitMessage(
        'members',
        (m) => m.members.some((x) => x.me && x.role === 'admin'),
        60000,
        'bruno’s list says he is an admin'
      )
      await choosePicture(h, 'Change picture', h.fixtures.file('png'))
      await h.click('Save', { within: '.modal-dialog' })
      const rooms = await h.waitMessage(
        'rooms',
        (m) => m.rooms.some((room) => room.name === ROOM(h) && room.photo && room.photo !== photo),
        60000,
        'the list with his picture'
      )
      const changed = rooms.rooms.find((room) => room.name === ROOM(h)).photo
      await seesPicture(h, changed, `Bruno ${h.tag}`)
      h.signal('changed', changed)
      await h.untilFile('c-done', 240000)
    },

    async c(h) {
      await h.signUp(`Cris ${h.tag}`, { look: 3 })
      await h.joinRoom(await h.untilFile('invite', 240000), ROOM(h))
      // a plain member's menu has no picture (once the members list says who's who)
      await h.waitMessage(
        'members',
        (m) => m.members.some((member) => member.me) && m.members.some((x) => x.owner),
        120000,
        'the members list, with the owner'
      )
      await openRoomMenu(h, ROOM(h))
      const labels = await h.js(() =>
        [...document.querySelectorAll('.menu .menu__label')].map((el) => el.textContent)
      )
      h.check(
        !labels.some((label) => /picture/i.test(label)),
        'a plain member’s room menu has no picture (' + labels.join(', ') + ')'
      )
      await h.key('.menu .menu__item', 'Escape')
      await h.until(() => !document.querySelector('.menu'), 'the menu closed')
      h.signal('c-checked')

      const photo = await h.untilFile('pictured', 240000)
      await seesPicture(h, photo, `Ana ${h.tag}`)
      const changed = await h.untilFile('changed', 240000)
      await seesPicture(h, changed, `Bruno ${h.tag}`)
      await h.untilFile('a-done', 240000)
      h.signal('c-done')
    }
  }
}

async function roomIdOf(h) {
  const message = await h.waitMessage(
    'rooms',
    (m) => m.rooms.some((room) => room.name === ROOM(h)),
    60000,
    'the room in the list'
  )
  return message.rooms.find((room) => room.name === ROOM(h)).id
}

// The room's right-click menu in the sidebar
async function openRoomMenu(h, name) {
  await h.until(
    (want) => {
      const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
        (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
      )
      if (!row) return false
      const box = row.getBoundingClientRect()
      row.dispatchEvent(
        new window.MouseEvent('contextmenu', {
          bubbles: true,
          clientX: box.left + 20,
          clientY: box.top + 10
        })
      )
      return !!document.querySelector('.menu')
    },
    `the menu of ${name}`,
    { args: [name] }
  )
}

// The room's menu, then `label`: the file dialog it opens is DevTools' to answer
// (Page.setInterceptFileChooserDialog), which picks `file` as a person would
async function choosePicture(h, label, file) {
  const dbg = h.win.webContents.debugger
  if (!dbg.isAttached()) dbg.attach('1.3')
  await dbg.sendCommand('Page.enable')
  await dbg.sendCommand('Page.setInterceptFileChooserDialog', { enabled: true })
  const opened = new Promise((resolve) => {
    const onmessage = (event, method, params) => {
      if (method !== 'Page.fileChooserOpened') return
      dbg.removeListener('message', onmessage)
      resolve(params)
    }
    dbg.on('message', onmessage)
  })
  await h.until(() => !document.querySelector('.modal-dialog'), 'no dialog open')
  await h.until(
    (want, item) => {
      // (a menu without it yet, before the members list came, goes as the next one opens)
      const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
        (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
      )
      if (!row) return false
      const box = row.getBoundingClientRect()
      row.dispatchEvent(
        new window.MouseEvent('contextmenu', {
          bubbles: true,
          clientX: box.left + 20,
          clientY: box.top + 10
        })
      )
      const found = [...document.querySelectorAll('.menu .menu__item')].find(
        (el) => el.textContent === item
      )
      found?.click()
      return !!found
    },
    `${label} in the menu of ${ROOM(h)}`,
    { ms: 60000, args: [ROOM(h), label] }
  )
  h.check(true, `the room’s menu has ${label}`)
  const { backendNodeId } = await Promise.race([
    opened,
    new Promise((resolve, reject) =>
      setTimeout(() => reject(new Error('no file dialog opened')), 15000)
    )
  ])
  await dbg.sendCommand('DOM.setFileInputFiles', { files: [file], backendNodeId })
  await dbg.sendCommand('Page.setInterceptFileChooserDialog', { enabled: false })
}

// Opens the members panel and someone's card
async function openCard(h, name) {
  await h.until(() => !document.querySelector('dialog.trust-modal'), 'no card open')
  await h.js(() => {
    const panel = document.querySelector('.members__list')
    if (panel && panel.getClientRects().length > 0) return
    document.querySelector('#pane-chat button[aria-label="Members"]')?.click()
  })
  await h.until(
    (who) => {
      const row = [...document.querySelectorAll('.members__list li.member--opens')].find((li) =>
        li.querySelector('.member__name')?.textContent.includes(who)
      )
      row?.click()
      return !!row
    },
    `${name}’s row in the members list`,
    { args: [name] }
  )
  await h.until(
    (who) =>
      document
        .querySelector('dialog.trust-modal--person[open] .trust-person__who')
        ?.textContent.includes(who),
    `${name}’s card`,
    { args: [name] }
  )
}

// In the page: whether an element's avatar shows a picture
function hasPicture(selector) {
  return !!document.querySelector(selector + ' .avatar img.avatar__photo')
}

// The picture in the sidebar's row and the header, and the history's line saying who changed it
async function seesPicture(h, photo, by) {
  await h.expect(
    (name, url) =>
      [...document.querySelectorAll('#sidebar button.room-row')].some(
        (row) =>
          row.querySelector('.room-row__name')?.textContent.trim() === name &&
          row.querySelector('.avatar img.avatar__photo')?.src === url
      ),
    'the sidebar shows the room’s picture',
    { ms: 120000, args: [ROOM(h), photo] }
  )
  await h.expect(
    (url) =>
      document.querySelector('#pane-chat .chat-header__avatar img.avatar__photo')?.src === url,
    'the header too',
    { args: [photo] }
  )
  await h.expect(
    (who) =>
      [...document.querySelectorAll('#pane-chat .pictured-divider')].some((li) =>
        li.textContent.includes(`${who} changed the room’s picture`)
      ),
    'the history says who changed it',
    { ms: 60000, args: [by] }
  )
}

// A click on the header's picture (a real mouse) opens it big, with the room's name under it and
// nothing to save; Escape closes it and the focus is back on the picture; Enter opens it again.
// photo null: the room's letter, an SVG
async function zoomRoom(h, photo) {
  const name = ROOM(h)
  const before = await h.js((sel) => {
    const el = document.querySelector(sel)
    return {
      role: el.getAttribute('role'),
      tab: el.tabIndex,
      label: el.getAttribute('aria-label'),
      cursor: window.getComputedStyle(el).cursor
    }
  }, HEADER_PIC)
  h.check(
    before.role === 'button' &&
      before.tab === 0 &&
      before.cursor === 'zoom-in' &&
      before.label.includes(name),
    `the header’s picture is a button with a zoom cursor (${JSON.stringify(before)})`
  )
  await pair.mouse(h, HEADER_PIC)
  await opened(h, name, photo)
  await realKey(h, 'Escape')
  await h.expect(() => !document.querySelector('.viewer'), 'Escape closes the viewer')
  h.check(
    await h.js((sel) => document.activeElement === document.querySelector(sel), HEADER_PIC),
    'the focus is back on the room’s picture'
  )
  await realKey(h, 'Enter')
  await opened(h, name, photo)
  await realKey(h, 'Escape')
  await h.expect(() => !document.querySelector('.viewer'), 'Escape closes it again')
}

async function opened(h, caption, photo) {
  await h.expect(
    (line, url) => {
      const viewer = document.querySelector('dialog.viewer[open]')
      const img = viewer?.querySelector('.viewer__img')
      return (
        !!img &&
        viewer.classList.contains('is-ready') &&
        img.complete &&
        img.naturalWidth > 0 &&
        viewer.querySelector('.viewer__caption')?.textContent === line &&
        (url ? img.src === url : decodeURIComponent(img.src).startsWith('data:image/svg+xml'))
      )
    },
    photo ? 'the room’s picture opens big with its name' : 'the room’s letter opens big',
    { args: [caption, photo], ms: 30000 }
  )
  const buttons = await h.js(() =>
    [...document.querySelectorAll('.viewer .viewer__btn')].map(
      (b) => b.getAttribute('aria-label') || b.textContent.trim()
    )
  )
  h.check(
    buttons.every((label) => /close/i.test(label)),
    `the viewer has nothing to save (${buttons.join(', ')})`
  )
}

async function realKey(h, keyCode) {
  const contents = h.win.webContents
  contents.sendInputEvent({ type: 'keyDown', keyCode })
  if (keyCode === 'Enter') contents.sendInputEvent({ type: 'char', keyCode: '\r' })
  contents.sendInputEvent({ type: 'keyUp', keyCode })
  await h.sleep(250)
}
