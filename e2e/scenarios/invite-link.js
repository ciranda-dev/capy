// capy:// invite links. Ana makes a room and copies its link from the invite menu
// (capy://join/<invite>). Bruno's app is running and signed out when the link reaches it as the
// system delivers one to a running Capy, a second launch with the link (second-instance): nothing
// opens until he has signed up, then the Join dialog does, with the invite in the field and Join
// on, and nothing is joined until he presses it. The same link again, once he's in, says "You’re
// already in this room"; a link with no invite in it says it isn't one, Join off; the ?invite= form
// fills the field the same way
const path = require('path')
const { spawn } = require('child_process')

const ROOM = (h) => `Link ${h.tag}`
const NOT_AN_INVITE = "That isn't a Capy invite: it has characters invites never use."

module.exports = {
  order: 13,
  plan: [['a', 'b']],
  timeout: 360000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      const invite = await h.inviteOf(ROOM(h))
      // the invite menu's Copy invite link: what it hands the clipboard, kept in the page (the
      // computer's own clipboard is the person's at the keyboard, and stays as it is)
      await h.js(() => {
        window.__copied = []
        navigator.clipboard.writeText = (text) => {
          window.__copied.push(String(text))
          return Promise.resolve()
        }
      })
      await h.clickSelector('#pane-chat .invite__more')
      await h.click('Copy invite link', { within: '.menu' })
      await h.until(() => document.querySelector('#pane-chat .invite--copied'), '"Copied"')
      const link = await h.js(() => window.__copied.at(-1) || '')
      h.check(link === 'capy://join/' + invite, 'Copy invite link gives capy://join/<invite>')
      h.signal('link', link)
      h.signal('invite', invite)
      await h.untilFile('b-done', 300000)
    },

    async b(h) {
      const calls = require('../lib/calls')(h)
      await h.booted()
      const link = await h.untilFile('link', 120000)
      const invite = await h.untilFile('invite')

      // Signed out: the link waits for the chats
      h.check(
        await h.js(() => typeof window.bridge.takeInviteLink === 'function'),
        'the window can take a link'
      )
      await deliver(h, link)
      await h.sleep(2000)
      h.check(
        await h.js(
          () => !document.getElementById('join-invite') && !!document.querySelector('.ob-card')
        ),
        'signed out, the link opens nothing yet'
      )
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await calls.record()
      await prefilled(h, invite, 'after sign-up, the Join dialog has the link’s invite, Join on')
      const asked = h.worker.messages.length
      await h.sleep(3000)
      h.check(
        (await h.js(() => !!document.getElementById('join-invite'))) &&
          !h.worker.messages
            .slice(asked)
            .some((m) => m.type === 'rooms' && m.rooms.some((r) => r.name === ROOM(h))),
        'nothing is joined until he presses Join'
      )
      await h.clickSelector('.modal-dialog button[type=submit]')
      await h.roomOpen(ROOM(h), 180000)
      h.check(true, 'Join takes him into the room')

      // The same link again: the room he's in
      await deliver(h, link)
      await prefilled(h, invite, 'the same link fills the dialog again')
      await h.clickSelector('.modal-dialog button[type=submit]')
      await calls.expectToast('already in this room', 'and says he’s already in the room')

      // A link with no invite in it
      await deliver(h, 'capy://join/not-an-invite')
      await h.expect(
        (want) => {
          const hint = document.querySelector('.modal-dialog .modal__hint')
          const join = document.querySelector('.modal-dialog button[type=submit]')
          return hint?.textContent === want && join?.disabled
        },
        'a link with no invite says it isn’t one, Join off',
        { args: [NOT_AN_INVITE] }
      )
      await h.click('Cancel', { within: '.modal-dialog' })

      // The ?invite= form
      await deliver(h, 'capy://join?invite=' + invite)
      await prefilled(h, invite, 'capy://join?invite=<invite> fills it the same way')
      await h.click('Cancel', { within: '.modal-dialog' })
      h.signal('b-done')
    }
  }
}

// The link as the system delivers it to a running Capy: a second launch of the app with the
// link, which hands it over (second-instance) and quits
async function deliver(h, link) {
  const app = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(
    process.execPath,
    [path.join(app, 'electron', 'main.js'), '--storage', h.storage, '--no-updates', link],
    { env, stdio: ['ignore', 'pipe', 'pipe'] }
  )
  let said = ''
  child.stdout.on('data', (data) => (said += data))
  child.stderr.on('data', (data) => (said += data))
  const code = await new Promise((resolve) => child.on('exit', resolve))
  h.log(
    `second launch with a link: exit ${code}; it said: ${said.trim().split('\n').slice(-6).join(' | ')}`
  )
}

async function prefilled(h, invite, what) {
  await h.expect(
    (want) => {
      const input = document.getElementById('join-invite')
      const join = document.querySelector('.modal-dialog button[type=submit]')
      return input?.value === want && join && !join.disabled
    },
    what,
    { args: [invite], ms: 30000 }
  )
}
