const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const { orgGroups } = require('./privacy/orgs')
const crypto = require('hypercore-crypto')

const APP = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
const INSTALLED = fs.existsSync(path.join(APP, 'node_modules', 'capy-enterprise', 'package.json'))
const WAIT = 800
const DAY = 24 * 60 * 60 * 1000
const PINNED = 'ba9c71b182591ce22f088a6504962f7a9bca9dfa649424133a0c9d3665922322'
const rootFile = (app) => path.join(app, 'node_modules', 'capy-enterprise', 'lib', 'orglicense.js')

module.exports = {
  order: 65,
  plan: [['a']],
  timeout: 420000,
  speech: false,
  // founding needs an activation Ciranda's root signed: this run alone gets a copy of the app with a throwaway root
  before(ctx) {
    if (!fs.existsSync(rootFile(ctx.app))) return
    const shipped = fs.readFileSync(rootFile(ctx.app), 'utf8')
    if (!shipped.includes(PINNED)) {
      throw new Error('the shipped capy-enterprise has lost the pinned root')
    }
    const app = path.join(ctx.work, 'app')
    execFileSync('cp', ['-cR', ctx.app, app])
    const root = crypto.keyPair()
    fs.writeFileSync(rootFile(app), shipped.replace(PINNED, root.publicKey.toString('hex')))
    ctx.env.CAPY_E2E_APP = app
    ctx.env.CAPY_E2E_ROOT = root.secretKey.toString('hex')
  },
  after(ctx) {
    fs.rmSync(path.join(ctx.work, 'app'), { recursive: true, force: true })
  },
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      const pause = (ms = WAIT) => new Promise((resolve) => setTimeout(resolve, ms))
      h.win.setBounds({ ...h.win.getBounds(), width: 1200, height: 900 })
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom('Family')
      await h.createRoom('Book club')
      await h.click('Later', { within: '#sidebar' })
      if (!INSTALLED) {
        await pause()
        h.check(
          await h.js(() => document.querySelectorAll('.side-group').length === 0),
          'without the extension the room list is one list'
        )
        return
      }

      await pause()
      h.check(
        await h.js(() => !/ORGANISATIONS/.test(document.getElementById('sidebar').textContent)),
        'no organisation yet: no Organisations section in the sidebar'
      )
      await h.clickSelector('#sidebar .side__heading .side__new')
      await h.expect(
        () =>
          ['Create an organisation', 'Join an organisation'].every((label) =>
            [...document.querySelectorAll('.menu button')].some((b) =>
              b.textContent.includes(label)
            )
          ),
        'the new room menu creates or joins an organisation'
      )
      await h.shot('new-room-menu')
      await h.key('body', 'Escape')

      const ask = async (message, answer, pred) => {
        const from = h.worker.messages.length
        await h.js(
          (m) => window.bridge.writeWorkerIPC('/workers/main.js', JSON.stringify(m)),
          message
        )
        const got = await h.poll(
          () =>
            h.worker.messages
              .slice(from)
              .find(
                (m) =>
                  (m.type === answer && pred(m)) ||
                  (m.type === 'error' && m.request === message.type)
              ),
          `${answer} for ${message.type}`,
          60000
        )
        if (got.type === 'error') throw new Error(message.type + ': ' + got.message)
        return got
      }
      const org = async (name, rooms) => {
        const { orgId } = await ask(
          { type: 'create-org', name, activation: await activationFor(h) },
          'org-created',
          () => true
        )
        for (const [room, kind] of rooms) {
          await ask(
            { type: 'create-org-room', orgId, name: room, kind },
            'org-changed',
            (m) => m.orgId === orgId && m.rooms.some((r) => r.name === room)
          )
        }
        return orgId
      }
      const acme = await org('Acme', [
        ['general', 'public'],
        ['design', 'public'],
        ['leadership', 'private']
      ])
      const beta = await org('Beta Studio', [])

      await h.expect(
        (id) => document.querySelectorAll(`.side-group[data-group="${id}"] .room-row`).length === 3,
        'Acme has its own section with its three rooms',
        { ms: 60000, args: [acme] }
      )
      await h.expect(
        () =>
          [...document.querySelectorAll('.side-group[data-group="personal"] .room-row__name')]
            .map((el) => el.textContent)
            .sort()
            .join() === 'Book club,Family',
        'the personal rooms stay apart'
      )
      await h.expect(
        (id) => !!document.querySelector(`.side-group[data-group="${id}"] .side-group__empty`),
        'an organization with no room says so',
        { args: [beta] }
      )
      await pause()
      await h.shot('sections-dark')
      await h.clickSelector(`.side-group__more[data-group="${acme}"]`)
      await h.expect(
        () =>
          [...document.querySelectorAll('.menu [role=menuitem]')].some(
            (item) => item.textContent.trim() === 'Open the admin console'
          ),
        'the section of an organization opens its console'
      )
      await pause(300)
      await h.shot('acme-menu')
      await h.key('.menu', 'Escape')
      await h.js(
        (id) => document.querySelector(`.side-group[data-group="${id}"]`).scrollIntoView(),
        beta
      )
      await h.clickSelector(`.side-group__more[data-group="${beta}"]`)
      await pause(300)
      await h.shot('beta-menu')
      await h.key('.menu', 'Escape')

      await settings.open('Organisations')
      await h.expect(
        () =>
          [...document.querySelectorAll('.set-main .set-item__name')]
            .map((name) => name.textContent)
            .sort()
            .join() === 'Acme,Beta Studio',
        'Settings lists the organisations'
      )
      await h.expect(
        () =>
          ['Open the admin console', 'Create an organisation', 'Join an organisation'].every(
            (label) =>
              [...document.querySelectorAll('.set-main button')].some(
                (button) => button.textContent === label
              )
          ),
        'with their console, and Create and Join'
      )
      await pause()
      await h.shot('settings-organisations')
      await settings.close()

      await h.click('general', { within: '#sidebar .side' })
      await h.expect(
        () =>
          document.querySelector('.chat-header__meta .org-tag__name')?.textContent ===
          'Room of Acme',
        'the header names the organization'
      )
      await pause()
      await h.shot('org-room-header')
      await h.clickSelector('.chat-header .invite__more')
      await h.expect(
        () => document.querySelector('.menu .menu__note')?.textContent.includes('Acme'),
        'its invite says whose room it is'
      )
      await pause(300)
      await h.shot('org-room-invite')
      await h.clickSelector('.menu .invite-menu__qr')
      await h.expect(
        () => !!document.querySelector('.trust-qr__room .org-tag'),
        'and so does its QR code'
      )
      await pause(1500)
      await h.shot('org-room-qr')
      await h.key('dialog[open]', 'Escape')
      await h.js(() => document.querySelector('dialog[open]')?.close())

      await h.click('Family', { within: '#sidebar .side' })
      await h.expect(
        () => !!document.querySelector('.chat-header__meta .org-tag--personal'),
        'a personal room says it is personal'
      )
      await pause()
      await h.shot('personal-room-header')

      await h.clickSelector(`.side-group__toggle[data-group="${acme}"]`)
      await h.expect(
        (id) =>
          document
            .querySelector(`.side-group__toggle[data-group="${id}"]`)
            .getAttribute('aria-expanded') === 'false',
        'a section folds',
        { args: [acme] }
      )
      await pause()
      await h.shot('acme-collapsed')
      await h.clickSelector(`.side-group__toggle[data-group="${acme}"]`)

      await h.type('#sidebar .side__search-input', 'acme')
      await h.expect(
        () => document.querySelectorAll('#sidebar .side__nav .room-row').length === 3,
        'searching for the organization finds its rooms'
      )
      await pause()
      await h.shot('search-org')
      await h.type('#sidebar .side__search-input', '')
      await orgGroups(h, ['Acme', 'Beta Studio'])

      await h.clickSelector('#sidebar .side__toggle')
      await h.expect(() => !!document.querySelector('.rail .rail-group'), 'the rail marks Acme')
      await pause()
      await h.shot('rail')
      await h.clickSelector('#sidebar .rail .rail__btn')

      await settings.open('Appearance')
      await h.clickSelector('.theme-card[data-theme="light"]')
      await settings.close()
      await h.click('general', { within: '#sidebar .side' })
      await pause()
      await h.shot('sections-light')

      await settings.open('Appearance')
      await h.clickSelector('.theme-card[data-theme="dark"]')
      await h.clickSelector('.lang-option[data-code="ar"]')
      await h.expect(() => document.documentElement.dir === 'rtl', 'Arabic, right to left')
      await h.clickSelector('.set-side__back')
      await h.expect(() => document.getElementById('app')?.dataset.view === 'main', 'back')
      await pause(1200)
      await h.shot('sections-ar')
      await h.clickSelector(`.side-group__toggle[data-group="${acme}"]`)
      await pause()
      await h.shot('acme-collapsed-ar')
      await h.clickSelector(`.side-group__toggle[data-group="${acme}"]`)

      for (const code of ['pt-BR', 'es']) {
        await h.js(async (lang) => {
          const settings = await import(new URL('js/settings.js', location.href).href)
          settings.set('language', lang)
        }, code)
        await h.expect((lang) => document.documentElement.lang === lang, code, { args: [code] })
        await pause(1200)
        await h.shot('sections-' + code)
      }

      h.win.setBounds({ ...h.win.getBounds(), width: 720, height: 640 })
      await pause(1200)
      await h.shot('small')
    }
  }
}

async function activationFor(h) {
  const license = require(rootFile(APP))
  const secretKey = Buffer.from(process.env.CAPY_E2E_ROOT, 'hex')
  const root = { publicKey: secretKey.subarray(32), secretKey }
  const me = await h.js(async () => (await import('./js/me.js')).getMe().key)
  const now = Date.now()
  const cert = license.certify(
    { signer: root.publicKey, from: now - DAY, until: now + 365 * DAY, release: '1.9.0' },
    root
  )
  const granted = license.activate(
    {
      identity: Buffer.from(me, 'hex'),
      seats: 50,
      issued: now,
      release: '1.9.0',
      paidUntil: now + 30 * DAY,
      trial: true
    },
    cert,
    root
  )
  return license.format(granted, license.ACTIVATION_PREFIX)
}
