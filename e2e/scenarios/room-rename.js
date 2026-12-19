const pair = require('../lib/pair')

const ROOM = (h) => `Rename ${h.tag}`
const NEW = (h) => `Renamed ${h.tag}`

module.exports = {
  order: 96,
  simple: true,
  plan: [['a', 'b']],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.untilFile('b-checked', 240000)

      await openRename(h, ROOM(h))
      await h.expect(
        (name) => document.querySelector('#rename-name')?.value === name,
        'the dialog starts with the room’s name',
        { args: [ROOM(h)] }
      )
      h.check(await saveDisabled(h), 'Save waits while the name is the same')
      await h.type('#rename-name', '   ')
      h.check(await saveDisabled(h), 'and while it’s empty')
      await h.key('#rename-name', 'Escape')
      await h.expect(() => !document.querySelector('#rename-name'), 'Esc closes the dialog')
      h.check(
        (await h.js(() => document.querySelector('#pane-chat .chat-header__name')?.textContent)) ===
          ROOM(h),
        'and the room keeps its name'
      )

      await openRename(h, ROOM(h))
      await h.type('#rename-name', NEW(h))
      h.check(!(await saveDisabled(h)), 'Save goes once the name is a new one')
      await h.focus()
      const contents = h.win.webContents
      contents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' })
      contents.sendInputEvent({ type: 'char', keyCode: '\r' })
      contents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' })
      await h.expect(() => !document.querySelector('#rename-name'), 'Enter saves and closes it')
      await seesNewName(h, `Ana ${h.tag}`)
      h.signal('renamed')
      await h.untilFile('b-done', 240000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.waitMessage(
        'members',
        (m) => m.members.some((member) => member.me) && m.members.some((x) => x.owner),
        120000,
        'the members list, with the owner'
      )
      await openRoomMenu(h, ROOM(h))
      h.check(
        !(await h.js(() =>
          [...document.querySelectorAll('.menu .menu__label')].some(
            (el) => el.textContent === 'Rename room'
          )
        )),
        'a plain member’s room menu has no Rename room'
      )
      h.check(
        await h.js(() =>
          [...document.querySelectorAll('.menu .menu__label')].some(
            (el) => el.textContent === 'Leave room'
          )
        ),
        'only what a member may do (Leave room)'
      )
      await h.key('.menu .menu__item', 'Escape')
      await h.until(() => !document.querySelector('.menu'), 'the menu closed')
      h.signal('b-checked')

      await h.untilFile('renamed', 240000)
      await seesNewName(h, `Ana ${h.tag}`)
      h.signal('b-done')
    }
  }
}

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

async function openRename(h, name) {
  await h.until(() => !document.querySelector('.modal-dialog'), 'no dialog open')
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
      const item = [...document.querySelectorAll('.menu .menu__item')].find(
        (el) => el.textContent === 'Rename room'
      )
      item?.click()
      return !!item
    },
    `Rename room in the menu of ${name}`,
    { ms: 60000, args: [name] }
  )
  await h.until(() => !!document.querySelector('#rename-name'), 'the rename dialog')
  h.check(true, 'the owner’s room menu has Rename room')
}

function saveDisabled(h) {
  return h.js(() => document.querySelector('.modal-dialog button[type=submit]')?.disabled === true)
}

async function seesNewName(h, by) {
  await h.expect(
    (name) =>
      [...document.querySelectorAll('#sidebar .room-row__name')].some(
        (el) => el.textContent.trim() === name
      ),
    'the sidebar says the new name',
    { ms: 120000, args: [NEW(h)] }
  )
  await h.expect(
    (name) => document.querySelector('#pane-chat .chat-header__name')?.textContent === name,
    'the header too',
    { args: [NEW(h)] }
  )
  await h.expect(
    (who, name) =>
      [...document.querySelectorAll('#pane-chat .renamed-divider')].some((li) =>
        li.textContent.includes(`${who} renamed the room to ${name}`)
      ),
    'the history says who renamed it',
    { ms: 60000, args: [by, NEW(h)] }
  )
}
