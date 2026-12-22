const fs = require('fs')
const path = require('path')

const NAMES = ['Bruno', 'Cris', 'Dani', 'Eva']

let joiners = null

module.exports = {
  order: 66,
  plan: [['a']],
  timeout: 600000,
  speech: false,
  before(ctx) {
    joiners = ctx.spawn(
      'joiners',
      process.execPath,
      ['e2e/joiners/index.js', ctx.shared, path.join(ctx.work, 'joiners')],
      {}
    )
  },
  async after(ctx) {
    for (const name of ['leave', 'done']) fs.writeFileSync(path.join(ctx.shared, name), '')
    const code = await exitOf(joiners, 60000)
    const failed = readSignal(ctx.shared, 'joiners-failed')
    if (failed !== null) throw new Error('the joiners failed: ' + failed)
    if (code !== 0) throw new Error('the joiners exited with ' + code)
  },
  roles: {
    async a(h) {
      h.win.setBounds({ ...h.win.getBounds(), width: 1200, height: 860 })
      await h.signUp('Ana')
      await h.createRoom('Design')
      await h.sendMessage('Welcome, everyone')
      await h.shareInvite('Design')
      const theme = await h.js(async () => (await import('./js/settings.js')).get('theme'))
      for (const name of NAMES) {
        await h.poll(
          () => h.hasFile('joined-' + name) || h.hasFile('joiners-failed'),
          name + ' to join',
          300000,
          500
        )
        if (h.hasFile('joiners-failed')) {
          throw new Error('the joiners failed: ' + (await h.untilFile('joiners-failed')))
        }
      }

      await shows(
        h,
        '^Bruno, Cris and 2 others joined · ',
        'four joins close together are one line'
      )
      await h.sleep(800)
      await h.shot('joined-grouped')

      await h.js(() =>
        [...document.querySelectorAll('#pane-chat .people-line__name')]
          .find((button) => /others/.test(button.textContent))
          .click()
      )
      await shows(h, '^Bruno, Cris, Dani and Eva joined · ', 'the others open into every name')
      h.check(
        await h.js(() => document.activeElement?.textContent === 'Dani'),
        'the focus goes to the first name it showed'
      )
      await h.shot('joined-everyone')

      h.signal('leave')
      await h.untilFile('left', 120000)
      const dani = (await h.untilFile('joined-Dani')).trim()
      await h.js(async (key) => {
        const { chat } = await import('./js/views/chat/state.js')
        const message = { type: 'set-banned', roomId: chat.current.id, key, banned: true }
        window.bridge.writeWorkerIPC('/workers/main.js', JSON.stringify(message))
      }, dani)
      await shows(h, '^Eva left · ', 'who left has a line')
      await shows(h, '^Dani was removed · ', 'and who was removed')
      await h.expect(
        () =>
          document.querySelector('#sidebar .room-row__preview')?.textContent.trim() ===
          'Dani was removed from the room',
        'the room list says it as the line does'
      )
      await h.sleep(800)
      await h.shot('left-and-removed')

      await h.js(() =>
        [...document.querySelectorAll('#pane-chat .people-line__name')]
          .find((button) => button.textContent === 'Bruno')
          .click()
      )
      await h.expect(
        () =>
          document.querySelector('dialog[open] .trust-person__head')?.textContent.includes('Bruno'),
        'a name opens the person’s card'
      )
      await h.sleep(500)
      await h.shot('person-card')
      await h.click('Close', { within: 'dialog[open]' })
      await h.expect(() => !document.querySelector('dialog[open]'), 'the card closes')

      await look(h, { theme: 'light' })
      await h.shot('light')
      await look(h, { language: 'ar', theme: 'dark' })
      await shows(h, 'انضم', 'the lines read in Arabic')
      await h.shot('arabic')
      await look(h, { language: 'en', theme })
    }
  }
}

function shows(h, pattern, what) {
  return h.expect(
    (want) =>
      [...document.querySelectorAll('#pane-chat ol.messages li.people-line')].some((li) =>
        new RegExp(want).test(li.querySelector('.people-line__body > span:last-child').textContent)
      ),
    what,
    { ms: 120000, args: [pattern] }
  )
}

async function look(h, { language, theme }) {
  await h.js(
    async (code, shade) => {
      const settings = await import('./js/settings.js')
      if (code) settings.set('language', code)
      if (shade) {
        settings.set('theme', shade)
        window.dispatchEvent(new Event('capy:look'))
      }
    },
    language || null,
    theme || null
  )
  await h.sleep(800)
}

function readSignal(dir, name) {
  try {
    return fs.readFileSync(path.join(dir, name), 'utf8')
  } catch {
    return null
  }
}

function exitOf(child, ms) {
  if (!child) return Promise.resolve(null)
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(child.exitCode)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('still running'), ms)
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })
}
