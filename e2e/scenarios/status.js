// ana picks Busy from her avatar in the sidebar; bruno sees the red dot on her avatar in the member
// list and "Busy" on her card. She picks Active again, and the dot is green. The picker has Active,
// Away, Busy and Invisible, with the line that says what Invisible does: no Automatic, since Capy
// never makes anyone Away by itself, and the window has no way left to ask how long the computer
// went unused.
const kit = require('../lib/kit')

const ROOM = (h) => `Status ${h.tag}`
// Each phase starts both apps again: finding each other over the public DHT took 7 s in a good run
// and more than 30 s when the DHT was slow, so bruno waits for ana to be online before the status
// checks, which are about her status, not the network
const FIND = 120000

async function anaOnline(h) {
  const roomId = await kit.roomIdOf(h, ROOM(h))
  await h.poll(() => kit.othersOnline(h, roomId) > 0, 'ana online again', FIND)
}

module.exports = {
  order: 13,
  plan: [
    ['a', 'b'],
    ['a-again', 'b-again'],
    ['a-active', 'b-active']
  ],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-in', 240000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      const invite = await h.untilFile('invite')
      await h.joinRoom(invite, ROOM(h))
      h.signal('b-in')
    },

    // Her own status, from her avatar in the sidebar
    async 'a-again'(h) {
      h.check((await h.booted()) === 'main', 'ana opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      await h.clickSelector('#sidebar .side__me-status')
      await h.sleep(400)
      await h.shot('picker')
      await h.expect(
        () => !!document.querySelector('.modal-dialog .status-list'),
        'the status picker opens'
      )
      // Four rows, Active checked: nothing was picked, and nothing on this computer moves it
      const rows = await h.js(() =>
        [...document.querySelectorAll('.modal-dialog .status-row')].map((row) => ({
          name: row.querySelector('.status-row__name')?.textContent,
          on: row.getAttribute('aria-checked') === 'true',
          text: row.textContent
        }))
      )
      h.check(
        rows.map((row) => row.name).join() === 'Active,Away,Busy,Invisible',
        `Active, Away, Busy and Invisible, no Automatic (${rows.map((row) => row.name).join(', ')})`
      )
      h.check(
        !!rows
          .find((row) => row.name === 'Invisible')
          ?.text.includes(
            'Others see you as not connected, with no typing or Seen. Your messages still go, and joining a call shows you in it'
          ),
        'Invisible says what it does: not connected, no typing or Seen, messages still go'
      )
      h.check(rows.find((row) => row.on)?.name === 'Active', 'Active is the one on')
      h.check(
        !(await h.js(() => document.querySelector('.modal-dialog')?.textContent || '')).includes(
          '10 minutes'
        ),
        'nothing says Away after a while without you'
      )
      h.check(
        await h.js(() => typeof window.bridge.idleSeconds === 'undefined'),
        'the window has no way to ask how long the computer went unused'
      )
      await h.click('Busy', { within: '.modal-dialog' })
      await h.expect(
        () => !!document.querySelector('#sidebar .side__me-status .avatar__online--busy'),
        'her own dot is red now'
      )
      // "Lasts" shows under the picked row only: Busy's
      await h.expect(() => {
        const on = document.querySelector('.modal-dialog .status-pick.is-on')
        const lasts = document.querySelectorAll('.modal-dialog .status-lasts:not([hidden])')
        return (
          !!on &&
          on.querySelector('.status-row__name')?.textContent === 'Busy' &&
          lasts.length === 1 &&
          on.contains(lasts[0])
        )
      }, 'how long it lasts shows under Busy alone')
      await h.shot('picker-busy')
      await h.key('.modal-dialog', 'Escape')
      // Settings shows the same chip: the red dot stays on her avatar, and it opens the picker
      await h.clickSelector('#sidebar .side__me-btn')
      await h.expect(
        () => !!document.querySelector('#view-settings .side__me-status .avatar__online--busy'),
        'the Settings chip wears the red dot too'
      )
      await h.shot('settings-chip')
      await h.clickSelector('#view-settings .side__me-status')
      await h.expect(
        () => !!document.querySelector('.modal-dialog .status-list'),
        'the picker opens from the Settings chip'
      )
      await h.key('.modal-dialog', 'Escape')
      await h.key('#view-settings', 'Escape')
      await h.expect(
        () => document.getElementById('app')?.dataset.view === 'main',
        'back to the rooms'
      )
      h.signal('a-busy')
      await h.untilFile('b-saw', 240000)
    },

    async 'b-again'(h) {
      h.check((await h.booted()) === 'main', 'bruno opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      await h.untilFile('a-busy', 240000)
      await anaOnline(h)
      // The member list: her dot is red
      await h.click('Members')
      await h.expect(
        () => !!document.querySelector('#pane-chat .member .avatar__online--busy'),
        'bruno sees the red dot on her avatar'
      )
      // Her card says Busy
      await h.until(
        (name) => {
          const row = [...document.querySelectorAll('#pane-chat .member')].find((el) =>
            el.textContent.includes(name)
          )
          row?.click()
          return !!row
        },
        'ana in the member list',
        { args: [`Ana ${h.tag}`] }
      )
      await h.expect(() => {
        const dialog = document.querySelector('dialog.trust-modal--person')
        return !!dialog && /Busy/.test(dialog.textContent)
      }, 'her card says Busy')
      await h.key('dialog.trust-modal--person', 'Escape')
      h.signal('b-saw')
    },

    // Back to Active: the dot is green again
    async 'a-active'(h) {
      h.check((await h.booted()) === 'main', 'ana is back')
      await h.roomOpen(ROOM(h), 60000)
      await h.untilFile('b-saw', 240000)
      await h.clickSelector('#sidebar .side__me-status')
      await h.click('Active', { within: '.modal-dialog' })
      await h.expect(() => {
        const dot = document.querySelector('#sidebar .side__me-status .avatar__online')
        return (
          !!dot &&
          !dot.classList.contains('avatar__online--busy') &&
          !dot.classList.contains('avatar__online--away')
        )
      }, 'her own dot is green again')
      await h.expect(
        () =>
          document.querySelector('.modal-dialog .status-pick.is-on .status-row__name')
            ?.textContent === 'Active',
        'and Active is the one checked'
      )
      await h.key('.modal-dialog', 'Escape')
      h.signal('a-active')
      await h.untilFile('b-green', 240000)
    },

    async 'b-active'(h) {
      h.check((await h.booted()) === 'main', 'bruno is back')
      await h.roomOpen(ROOM(h), 60000)
      await h.untilFile('a-active', 240000)
      await anaOnline(h)
      await h.click('Members')
      await h.expect(() => {
        const dot = document.querySelector('#pane-chat .member .avatar__online')
        return (
          !!dot &&
          !dot.classList.contains('avatar__online--busy') &&
          !dot.classList.contains('avatar__online--away')
        )
      }, 'and the dot on her avatar is green again')
      h.signal('b-green')
    }
  }
}
