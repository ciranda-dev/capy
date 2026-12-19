// More of Capy's flows, for the identity, devices and feedback scenarios: restoring the 24
// words on another device, Settings' tabs, and asking the worker something. Scenarios require
// it and pass their `h`:
//
//   const flows = require('../lib/flows')
//   await flows.restore(h, words)            // 'pairing' (it waits for your other devices) or 'main'
//   const link = await flows.addDevice(h)    // Settings → Devices → Add a device (words device)
//   await flows.link(h, link)                // I already use Capy → Link to my account
//   await flows.openSettings(h, 'Devices')
//   await flows.backToRooms(h)
//   const contacts = await flows.ask(h, 'get-contacts', {}, 'contacts')
//   await flows.alive(h)                      // PASS when the worker still answers
const os = require('os')

// what every screen calls a device, its type and the code from its writer key, "Mac · i1hp55"
// (renderer/js/device-label.js); a device that asks on a link says its type alone
const TYPE = '(?:Mac|Windows|Linux|iPhone|Android|Device)'
const LABEL = new RegExp(`^${TYPE} · [ybndrfg8ejkmcpqxot1uwisza345h769]{6}$`)
const ADDED = new RegExp(`(${TYPE} · [ybndrfg8ejkmcpqxot1uwisza345h769]{6}) is added\\.`)

// This computer's own name, as the system says it ("Lias-MacBook-Pro.local") and shortened ("Lias
// MacBook Pro"): no screen or device message may carry it
function hostNames() {
  const host = os.hostname().replace(/\.local$/i, '')
  return [...new Set([host, host.replace(/[-_]+/g, ' ')])].filter((name) => name.length >= 4)
}

// The first of this computer's names found in `text`, or null
function hostIn(text) {
  return hostNames().find((name) => String(text).includes(name)) || null
}

// Settings' tabs by the label of their row in its menu: 'Profile', 'Recovery words',
// 'Devices', 'Privacy & security', 'Help & feedback', …
async function openSettings(h, tab) {
  const view = await h.js(() => document.getElementById('app').dataset.view)
  if (view !== 'settings') {
    await h.until(() => {
      const button = document.querySelector('#sidebar .side__me-btn, .rail__me')
      button?.click()
      return document.getElementById('app').dataset.view === 'settings'
    }, 'Settings to open')
  }
  await h.until(
    (label) => {
      const row = [...document.querySelectorAll('.set-nav')].find(
        (el) => el.querySelector('.set-nav__name')?.textContent.trim() === label
      )
      row?.click()
      return row?.getAttribute('aria-current') === 'page'
    },
    `the Settings tab ${tab}`,
    { args: [tab] }
  )
}

// From Settings back to the rooms
async function backToRooms(h) {
  await h.until(() => {
    if (document.getElementById('app').dataset.view === 'main') return true
    document.querySelector('.set-side__back')?.click()
    return document.getElementById('app').dataset.view === 'main'
  }, 'the rooms to come back')
}

// the way to the 24 words' grid: I already use Capy → Recovery → its warning's Continue to my 24
// words
async function toRecovery(h) {
  await h.click('I already use Capy', { within: '#view-onboarding' })
  await h.click('Recovery', { within: '#view-onboarding' })
  await h.expect(
    () =>
      document.querySelector('#view-onboarding .ob-card__title')?.textContent.trim() === 'Recovery',
    'Recovery warns first, before any word is asked'
  )
  await h.click('Continue to my 24 words', { within: '#view-onboarding' })
}

// Recovery: I already use Capy → Recovery → the warning, then the 24 words pasted into the first
// box (they fill the grid), then Restore. Resolves 'pairing' when this device waits for another one
// of yours, or 'main' once it's in the rooms (the done card's Open Capy and the tour clicked
// through)
async function restore(h, words, { ms = 180000 } = {}) {
  const view = await h.booted()
  if (view !== 'onboarding') throw new Error('restore: the app opened signed in')
  await toRecovery(h)
  await h.until(
    (list) => {
      const inputs = [...document.querySelectorAll('#view-onboarding .ob-restore__cell input')]
      if (inputs.length !== 24) return false
      const first = inputs[0]
      first.focus()
      first.value = list.join(' ')
      first.dispatchEvent(new Event('input', { bubbles: true }))
      return inputs.every((input, i) => input.value === list[i])
    },
    'the 24 words in the restore grid',
    { args: [words] }
  )
  await h.click('Restore identity', { within: '#view-onboarding' })
  const where = await h.until(
    () => {
      const title = document.querySelector('#view-onboarding .ob-card__title')?.textContent.trim()
      if (title === 'Looking for your other devices') return 'pairing'
      const enter = [...document.querySelectorAll('#view-onboarding button')].some(
        (button) => button.textContent.trim() === 'Open Capy'
      )
      return enter ? 'restored' : null
    },
    'the restore to find the identity',
    60000
  )
  return where === 'pairing' ? 'pairing' : enterRestored(h, ms)
}

// After a restore: once the account came over, the "You’re in" card's Open Capy, and the tour
async function enterRestored(h, ms = 180000) {
  await h.click('Open Capy', { within: '#view-onboarding', timeout: ms })
  await h.tour()
  await h.until(() => document.getElementById('app').dataset.view === 'main', 'the rooms screen')
  return 'main'
}

// Sends the worker a message from the page, as the views do, and resolves with the first
// message of type `answer` that comes after it and passes `pred`
async function ask(h, type, payload = {}, answer = type, pred = () => true, ms = 30000) {
  const from = h.worker.messages.length
  await h.js(
    (message) => window.bridge.writeWorkerIPC('/workers/main.js', JSON.stringify(message)),
    { type, ...payload }
  )
  return h.poll(
    () => h.worker.messages.slice(from).find((m) => m.type === answer && pred(m)),
    `the worker's answer to ${type}`,
    ms
  )
}

// PASS when the worker still answers (a request a crashed worker can't), and no worker exit
// is in the window's error log
async function alive(h, what = 'the worker is still running') {
  const answered = await ask(h, 'get-contacts', {}, 'contacts').then(Boolean, () => false)
  const exits = await h.js(() => {
    try {
      const log = JSON.parse(localStorage.getItem('capy:errors') || '[]')
      return log.filter((entry) => entry.source === 'worker').length
    } catch {
      return 0
    }
  })
  return h.check(answered && exits === 0, what)
}

// On the device that keeps the words: Settings → Devices → Add a device. The dialog shows the QR
// and the link; resolves with the link (the worker's device-link message)
async function addDevice(h) {
  const from = h.worker.messages.length
  await openSettings(h, 'Devices')
  await h.click('Add a device', { within: '.set-main' })
  const made = await h.poll(
    () => h.worker.messages.slice(from).find((m) => m.type === 'device-link' && m.link),
    'the device link',
    30000
  )
  await h.expect(
    () => !!document.querySelector('dialog.dlink svg[role="img"]'),
    'Add a device shows its QR code'
  )
  return made.link
}

// On the new device: I already use Capy → Link to my account → the link pasted → Link. Resolves
// once it waits for Accept on the other device ("Accept it on Mac · i1hp55", the other device's
// type and code, never its host name), which the other device's accept() holds back for a signal
// this one gives then
async function link(h, text) {
  const view = await h.booted()
  if (view !== 'onboarding') throw new Error('link: the app opened signed in')
  await h.click('I already use Capy', { within: '#view-onboarding' })
  await h.click('Link to my account', { within: '#view-onboarding' })
  await h.type('#view-onboarding #ob-link', text)
  await h.click('Link', { within: '#view-onboarding' })
  const title = await h.expect(
    () => {
      const text = document.querySelector('#view-onboarding .ob-card__title')?.textContent.trim()
      return /^Accept it on /.test(text || '') && text
    },
    'the new device waits: "Accept it on …"',
    120000
  )
  const where = title.slice('Accept it on '.length)
  h.check(LABEL.test(where), `it names the other device by its type and code: "${where}"`)
  const host = hostIn(await h.js(() => document.getElementById('view-onboarding').textContent))
  h.check(!host, 'no host name on the screen' + (host ? ` ("${host}")` : ''))
}

// On the device that keeps the words: the request in the open Add-a-device dialog, or as the card
// at the top of the room list, with the type the new device says it is ("Mac", never its host
// name); Accept, then "Mac · i1hp55 is added." (its type and the code from its writer key).
// Resolves with that label. `after`: a signal to wait for before Accept, the new device's once it
// shows "Accept it on …"
async function accept(h, { ms = 120000, after = null } = {}) {
  const asked = await h.waitMessage(
    'device-link-state',
    (m) => m.state === 'asked' && m.name,
    ms,
    'a device asks to be added'
  )
  const name = asked.name
  await h.expect(
    (want) => {
      const where = document.querySelector('dialog.dlink') || document.querySelector('.ask-card')
      return (
        !!where &&
        where.textContent.includes('Add this device?') &&
        where.textContent.includes(want)
      )
    },
    `"Add this device?" says it is ${name}`,
    { args: [name], ms }
  )
  h.check(
    new RegExp(`^${TYPE}$`).test(name),
    `the request carries only the device's type ("${name}")`
  )
  const askedHost = hostIn(JSON.stringify(asked))
  h.check(!askedHost, 'no host name in the request' + (askedHost ? ` ("${askedHost}")` : ''))
  if (after) await h.untilFile(after, ms)
  await h.until(() => {
    const where = document.querySelector('dialog.dlink') || document.querySelector('.ask-card')
    const button = [...(where?.querySelectorAll('button') || [])].find(
      (b) => b.textContent.trim() === 'Accept'
    )
    button?.click()
    return !!button
  }, 'Accept')
  const added = await h.waitMessage(
    'device-link-state',
    (m) => m.state === 'added' && typeof m.code === 'string' && m.code !== '',
    ms,
    'the worker says the device is added, with its code'
  )
  const label = `${name} · ${added.code}`
  h.check(LABEL.test(label), `its label is its type and a 6-character code: "${label}"`)
  const shown = await h.expect(
    (source) => {
      const text = [...document.querySelectorAll('dialog.dlink, .ask-card')]
        .map((el) => el.textContent)
        .join(' ')
      return new RegExp(source).exec(text)?.[1] || null
    },
    `"${label} is added."`,
    { args: [ADDED.source], ms }
  )
  h.check(shown === label, `the screen names it "${shown}"`)
  const host = hostIn(
    await h.js(() =>
      [...document.querySelectorAll('dialog.dlink, .ask-card')].map((el) => el.textContent).join()
    )
  )
  h.check(!host, 'no host name where it is added' + (host ? ` ("${host}")` : ''))
  return label
}

module.exports = {
  LABEL,
  hostIn,
  openSettings,
  backToRooms,
  toRecovery,
  restore,
  enterRestored,
  addDevice,
  link,
  accept,
  ask,
  alive
}
