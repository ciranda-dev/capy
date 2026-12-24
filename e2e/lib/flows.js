const os = require('os')

const TYPE = '(?:Mac|Windows|Linux|iPhone|Android|Device)'
const LABEL = new RegExp(`^${TYPE} · [ybndrfg8ejkmcpqxot1uwisza345h769]{6}$`)
const ADDED = new RegExp(`(${TYPE} · [ybndrfg8ejkmcpqxot1uwisza345h769]{6}) is added\\.`)

function hostNames() {
  const host = os.hostname().replace(/\.local$/i, '')
  return [...new Set([host, host.replace(/[-_]+/g, ' ')])].filter((name) => name.length >= 4)
}

function hostIn(text) {
  return hostNames().find((name) => String(text).includes(name)) || null
}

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

async function backToRooms(h) {
  await h.until(() => {
    if (document.getElementById('app').dataset.view === 'main') return true
    document.querySelector('.set-side__back')?.click()
    return document.getElementById('app').dataset.view === 'main'
  }, 'the rooms to come back')
}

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

async function enterRestored(h, ms = 180000) {
  await h.click('Open Capy', { within: '#view-onboarding', timeout: ms })
  await h.tour()
  await h.until(() => document.getElementById('app').dataset.view === 'main', 'the rooms screen')
  return 'main'
}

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
  // with no PIN and no Touch ID, the lock falls through to Capy's own confirmation
  await h.click('Continue')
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
