const fs = require('fs')
const path = require('path')
const flows = require('../lib/flows')

const ROOM = (h) => `Erase ${h.tag}`
const TEXT = 'Kept by the people in the room'

module.exports = {
  order: 133,
  plan: [['a', 'laptop']],
  timeout: 600000,
  speech: false,
  roles: {
    async a(h) {
      const words = await h.signUp(`Ana ${h.tag}`)
      const me = await h.waitMessage('identity', (m) => m.me?.name)
      const key = me.me.key
      h.signal('a-words', words.join(' '))
      await h.createRoom(ROOM(h))
      await h.sendMessage(TEXT)
      h.signal('desk-ready')
      await h.untilFile('laptop-in', 300000)

      await logOut(h)
      const where = await flows.restore(h, words)
      h.check(where === 'main', 'after a log out the same words open the account at once')
      await h.openRoom(ROOM(h))
      await h.expectMessage(TEXT, 30000)

      const appStorage = path.join(h.storage, 'app-storage')
      const keys = path.join(appStorage, 'message-keys', key)
      h.check(fs.existsSync(keys), 'the identity’s message keys are on the desk')
      const sealedWords = path.join(appStorage, 'identity-mnemonic.sealed')
      const plainWords = path.join(appStorage, 'identity-mnemonic.txt')
      h.check(
        fs.existsSync(sealedWords) !== fs.existsSync(plainWords),
        `the words are in one file: ${fs.existsSync(sealedWords) ? 'sealed' : 'plain (no keychain)'}`
      )
      h.check(
        !(await h.js(() =>
          [...document.querySelectorAll('.set-nav__name')].some(
            (el) =>
              el.textContent === 'Log out' && el.closest('.set-nav').hasAttribute('aria-current')
          )
        )),
        'the Log out row is no tab'
      )
      await flows.openSettings(h, 'Privacy & security')
      h.check(
        await h.js(() => {
          const cards = document.querySelectorAll(
            '.set-panel[aria-label="Privacy & security"] .set-card'
          )
          return cards.length > 1 && cards[cards.length - 1].classList.contains('set-card--danger')
        }),
        'erasing is the last, quiet section of Privacy & security'
      )
      await h.js(() => document.querySelector('.set-card--danger').scrollIntoView({ block: 'end' }))
      await h.shot('erase-section')
      await h.click('Log out and erase', { within: '.set-card--danger' })
      const said = await h.until(
        () => document.querySelector('dialog.set-modal')?.textContent || null,
        'the erase’s confirm'
      )
      h.check(
        said.includes('destroys what opens this account'),
        'the confirm says the account is made unopenable first'
      )
      h.check(said.includes('stay with the other people'), 'and that the others keep the rooms')
      h.check(said.includes('Not reached'), 'and what it can’t reach')
      await h.shot('confirm')
      await confirm(h, 'Log out and erase')
      const cover = await h.until(
        () => {
          const splash = document.getElementById('splash')
          if (!splash.classList.contains('splash--leaving')) return null
          return {
            up: !splash.classList.contains('splash--hidden'),
            text: splash.textContent,
            inert: document.getElementById('app').hasAttribute('inert'),
            dialog: !!document.querySelector('dialog.set-modal')
          }
        },
        'the cover over the window',
        10000
      )
      h.log('cover: ' + JSON.stringify(cover))
      h.check(
        cover.up && cover.inert && !cover.dialog,
        'the cover is up and nothing under it answers'
      )
      h.check(
        cover.text.includes('Erasing this account’s copy on this') &&
          cover.text.includes('Your rooms stay with the people in them'),
        'it says what is happening and what stays'
      )
      await h.shot('erase-cover')
      await h.poll(
        () => h.worker.messages.findLast((m) => m.type === 'identity')?.state === 'none',
        'the erase',
        120000
      )
      await lifted(h)
      h.check(!fs.existsSync(keys), 'the message keys and prekeys are gone')
      h.check(!fs.existsSync(path.join(appStorage, 'cleared-files', key)), 'and the freed-up list')
      h.check(!fs.existsSync(path.join(appStorage, 'identity-mnemonic.txt')), 'and the words')
      h.check(
        !fs.existsSync(path.join(appStorage, 'identity-mnemonic.sealed')),
        'sealed or not (1.0.15)'
      )
      const plans = fs.readdirSync(path.join(appStorage, 'erasing'))
      h.check(!plans.some((name) => name.startsWith(key)), 'the erase finished: no plan is left')
      h.check(plans.includes('generations.json'), 'the generations file')
      h.check(
        !fs
          .readFileSync(path.join(appStorage, 'erasing', 'generations.json'), 'utf8')
          .includes(key),
        'which doesn’t name the identity'
      )

      const back = await flows.restore(h, words)
      h.check(back === 'pairing', 'the desk starts empty and looks for her other devices')
      h.signal('desk-asks')
      await flows.enterRestored(h, 240000)
      await h.expect(
        (want) =>
          [...document.querySelectorAll('#sidebar button.room-row .room-row__name')].some(
            (el) => el.textContent.trim() === want
          ),
        'the room is back on the desk',
        { args: [ROOM(h)], ms: 180000 }
      )
      await h.openRoom(ROOM(h))
      await h.expectMessage(TEXT, 180000)
      await h.shot('back')
      h.signal('desk-done')
    },

    async laptop(h) {
      await h.booted()
      const words = (await h.untilFile('a-words')).split(' ')
      await h.untilFile('desk-ready', 300000)
      const where = await flows.restore(h, words)
      h.check(where === 'pairing', 'the laptop waits for the desk')
      await flows.enterRestored(h)
      await h.openRoom(ROOM(h))
      await h.expectMessage(TEXT, 180000)
      h.signal('laptop-in')
      await h.untilFile('desk-done', 540000)
    }
  }
}

async function logOut(h) {
  await flows.openSettings(h, 'Profile')
  await h.clickSelector('.set-side__out .set-nav')
  const said = await h.until(
    () => document.querySelector('dialog.set-modal')?.textContent || null,
    'the log out’s confirm'
  )
  h.check(said.startsWith('Log out?'), 'it asks "Log out?"')
  h.check(said.includes('Your rooms stay here'), 'and says the rooms stay')
  h.check(!said.toLowerCase().includes('erase'), 'and says nothing of erasing')
  h.check(
    said.includes('You haven’t saved your 24 words on this computer.'),
    'and that the words were never saved here'
  )
  h.check(
    await h.js(() =>
      [...document.querySelectorAll('dialog.set-modal button')].some(
        (el) => el.textContent.trim() === 'Save my words first'
      )
    ),
    'with "Save my words first"'
  )
  await h.shot('logout-confirm')
  await confirm(h, 'Log out')
  await h.poll(
    () => h.worker.messages.findLast((m) => m.type === 'identity')?.state === 'none',
    'the log out',
    30000
  )
  await lifted(h)
}

async function lifted(h) {
  await h.until(
    () =>
      document.getElementById('app').dataset.view === 'onboarding' &&
      document.getElementById('splash').classList.contains('splash--hidden') &&
      !document.getElementById('app').hasAttribute('inert'),
    'the cover to lift over the first screen'
  )
  h.check(true, 'the cover lifted over the first screen')
}

async function confirm(h, label) {
  await h.until(() => {
    const box = document.querySelector('dialog.set-modal .set-modal__check input')
    if (box && !box.checked) box.click()
    return !!box?.checked
  }, 'the confirm’s "I have my 24 words written down"')
  const busy = await h.js((want) => {
    const dialog = document.querySelector('dialog.set-modal')
    const button = [...dialog.querySelectorAll('button')].find(
      (el) => el.textContent.trim() === want
    )
    button.click()
    const cancel = [...dialog.querySelectorAll('button')].find(
      (el) => el.textContent.trim() === 'Cancel'
    )
    return {
      busy: button.classList.contains('is-busy') && button.getAttribute('aria-busy') === 'true',
      off: cancel.disabled && dialog.querySelector('.set-modal__check input').disabled
    }
  }, label)
  h.check(busy.busy, `"${label}" turns busy at the click`)
  h.check(busy.off, 'and Cancel and the tick go off')
}
