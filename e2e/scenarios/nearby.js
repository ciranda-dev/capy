const ROOM = (h) => `Nearby ${h.tag}`
const HELLO = 'Hello from Ana, no internet needed'
const HI = 'Hi Ana, Bruno on the same network'

module.exports = {
  order: 64,
  plan: [
    ['a', 'b'],
    ['a-again', 'b-again']
  ],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await useNearby(h, true)
    },
    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await useNearby(h, false)
    },
    async 'a-again'(h) {
      await h.booted()
      await heard(h)
      await shot(h, 'found-dark')
      const settings = require('../lib/settings')(h)
      await settings.close()
      await h.createRoom(ROOM(h))
      await h.sendMessage(HELLO)
      await h.shareInvite(ROOM(h))
      await h.expectMessage(HI, 180000)
      h.signal('a-done')
    },
    async 'b-again'(h) {
      await h.booted()
      await heard(h)
      const settings = require('../lib/settings')(h)
      await settings.close()
      const invite = await h.untilFile('invite')
      await h.joinRoom(invite, ROOM(h))
      await h.expectMessage(HELLO, 180000)
      await h.sendMessage(HI)
      await h.untilFile('a-done')
    }
  }
}

async function useNearby(h, shots) {
  const settings = require('../lib/settings')(h)
  h.win.setContentSize(1280, 900)
  await settings.open('Network')
  await h.expect(
    () => !document.querySelector('.net-advanced')?.hidden,
    'the Advanced network card'
  )
  await h.click('Local network only', { within: '.net-advanced' })
  await h.expect(
    () => document.querySelector('dialog.set-modal .set-modal__title')?.textContent,
    'the confirm'
  )
  if (shots) {
    await h.sleep(300)
    await h.shot('nearby-confirm-dark')
  }
  await h.click('Use local network only', { within: 'dialog.set-modal' })
  await h.expect(
    () => document.querySelectorAll('.net-mode')[2]?.getAttribute('aria-checked') === 'true',
    'Local network only is the mode'
  )
  await h.expect(
    () => !document.querySelector('.net-restart')?.hidden,
    'Restart Capy to use the new network.'
  )
  if (shots) await shot(h, 'nearby-saved-dark')
}

async function heard(h) {
  const settings = require('../lib/settings')(h)
  h.win.setContentSize(1280, 900)
  await settings.open('Network')
  await h.expect(
    () =>
      /local network/.test(document.querySelector('.net-nearby:not([hidden]) strong')?.textContent),
    'the local network line'
  )
  h.win.setContentSize(1280, 1700)
  await h.sleep(1500)
  await shot(h, 'running-dark', '.net-nearby')
  h.win.setContentSize(1280, 900)
  const said = await h.expect(
    () => {
      const line = document.querySelector('.net-nearby')
      return line?.classList.contains('net-strip--info') &&
        /1 other device found$/.test(line.textContent)
        ? line.textContent
        : null
    },
    'the card says the worker heard the other device on the local network',
    { ms: 120000 }
  )
  h.log(said)
  const hero = await h.expect(
    () => {
      const head = document.querySelector('.net-hero')
      return head?.querySelector('.net-state')?.textContent === 'Local network only'
        ? head.querySelector('.set-hero__title')?.textContent
        : null
    },
    'the tab heads with the local network, not the internet',
    { ms: 60000 }
  )
  h.check(hero === 'On the local network', `title: ${hero}`)
  await shot(h, 'heading-dark', '.net-hero')
  await h.click('Test again', { within: '.net-panel' })
  const result = await h.expect(
    () => {
      const line = document.querySelector('.net-test')?.textContent || ''
      return /answered|didn’t answer|Not on the network yet/.test(line) ? line : null
    },
    'a test result',
    60000
  )
  h.check(
    result === 'The local network answered.',
    `the local network answered the test: ${result}`
  )
}

async function shot(h, name, selector = '.net-modes') {
  await h.js((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), selector)
  await h.sleep(400)
  return h.shot(name)
}
