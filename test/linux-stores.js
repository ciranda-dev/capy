const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const stubbed = isBare ? null : require('./helpers/electron-stub.js')
const installer = (t) => stubbed(t, 'install')

async function start(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  return app
}

const place = (kind, extra = {}) => ({
  type: 'update-status',
  enabled: kind === 'appimage',
  state: 'current',
  place: { kind, path: '/home/ana/Applications/Capy.AppImage', writable: true, ...extra }
})

test(
  'should tell an AppImage once that the Snap Store has Capy too, with the beta command',
  { skip: isBare },
  async (t) => {
    const app = await start(t)
    const opened = []
    globalThis.bridge.openLink = (url) => opened.push(url)
    const card = () => document.querySelector('.side__update--stores')
    t.ok(card(), 'the sidebar has a place for it')
    t.ok(card().hidden, 'nothing to say before the worker says where Capy is')

    app.frame(place('appimage'))
    await app.settle(20)
    t.absent(card().hidden, 'it shows on the AppImage')
    const text = card().textContent
    t.ok(text.includes('Capy is also in the Snap Store'))
    t.ok(text.includes('This AppImage keeps updating itself, so nothing needs to change.'))
    t.ok(
      text.includes('add it as a new device from the one that keeps your 24 words'),
      'the snap is linked as a new device, the usual way, not signed in with the words'
    )
    t.absent(/Flathub|1\.0\.11|last AppImage/.test(text), 'no Flathub, and no end of the AppImage')
    const code = card().querySelector('.side__update-code')
    t.is(code.textContent, 'sudo snap install capy --beta', 'the snap is on the beta channel')
    t.is(code.dir, 'ltr', 'a command reads left to right in Arabic too')
    t.ok(card().querySelector('.side__update-copy'), 'with Copy')
    const buttons = [...card().querySelectorAll('button')].map((b) => b.textContent)
    t.alike(buttons, ['Copy', 'Got it'], 'nothing else to press: no store page to open')

    card().querySelector('.side__update-later').click()
    await app.settle(5)
    t.ok(card().hidden, 'Got it puts it away')
    t.is(localStorage.getItem('capy:linux-snap-seen'), '1', 'for good, on this device')
    app.frame(place('appimage'))
    await app.settle(20)
    t.ok(card().hidden, 'and it stays away')
    t.alike(opened, [], 'no web page opened')
  }
)

test(
  'should show it even to someone who put away 1.0.11’s card, and never on a snap or a flatpak',
  { skip: isBare },
  async (t) => {
    const app = await start(t)
    const card = () => document.querySelector('.side__update--stores')
    localStorage.setItem('capy:linux-stores-seen', '1')

    app.frame(place('snap', { writable: false, reason: 'store' }))
    app.frame(place('flatpak', { writable: false, reason: 'store' }))
    app.frame(place('app'))
    await app.settle(20)
    t.ok(card().hidden, 'a snap, a flatpak or a Mac: no card')

    app.frame(place('appimage'))
    await app.settle(20)
    t.absent(card().hidden, 'this card says the AppImage goes on, so it shows once more')
  }
)

test('should say truly how each Linux copy updates', { skip: isBare }, async (t) => {
  const app = await start(t)
  const { reasonText, nextText } = await app.load('js/update.js')
  t.is(
    reasonText('store', { place: { kind: 'snap' } }),
    'This copy of Capy updates through the Snap Store’s beta channel.'
  )
  t.is(
    reasonText('store', { place: { kind: 'flatpak' } }),
    'This copy of Capy updates through Flatpak.',
    'no Flathub until Flathub lists Capy'
  )
  t.is(
    reasonText('store-only', { place: { kind: 'appimage' }, version: '1.0.13' }),
    'Version v1.0.13 has no AppImage for this computer yet. Capy keeps looking by itself.',
    'a release with no AppImage for this computer is only waited for'
  )
  t.is(
    reasonText('store-only', { place: { kind: 'appimage' } }),
    'The newest version has no AppImage for this computer yet. Capy keeps looking by itself.'
  )
  t.is(nextText('store-only', {}), '', 'the sentence already says what happens next')
  t.is(
    reasonText('package', { place: { kind: 'linux' } }),
    'This copy of Capy was installed from a .deb or .rpm package: to update it, install the newer package from capy.ciranda.dev.',
    'a .deb or an .rpm updates with a newer package'
  )
  t.is(nextText('package', {}), '', 'nothing to try again by itself')
  const { updatedBy } = await app.load('js/update.js')
  const { appPath } = installer(t)
  const status = (kind, reason, path, enabled = false) => ({
    enabled,
    place: { kind, path, writable: false, reason }
  })
  const installed = appPath({ env: {}, resourcesPath: '/usr/lib/capy/resources' })
  t.is(
    updatedBy(status('snap', 'store', '/snap/capy/12/Capy')),
    'store',
    'the Snap Store updates a snap'
  )
  t.is(
    updatedBy(status('linux', 'not-appimage', installed)),
    'package',
    'a newer package updates a .deb or an .rpm'
  )
  t.is(
    updatedBy(status('linux', 'not-appimage', '/usr/lib/capybara')),
    null,
    'only Capy’s own folder'
  )
  t.is(
    updatedBy(
      status(
        'linux',
        'not-appimage',
        appPath({ env: {}, resourcesPath: '/home/ana/Capy-linux-x64/resources' })
      )
    ),
    null,
    'nor is an unpacked copy, which no package installed'
  )
  t.is(
    updatedBy({ enabled: true, place: { kind: 'appimage', writable: true, reason: null } }),
    null
  )
})

test(
  'should tell a .deb or an .rpm copy in About how it updates, not warn',
  { skip: isBare },
  async (t) => {
    const app = await start(t)
    const events = await app.load('js/events.js')
    const { appPath } = installer(t)
    events.emit('open-settings', { tab: 'about' })
    await app.settle(50)
    const say = () => document.querySelector('.update-facts__say')
    const copy = (path, enabled) =>
      app.frame({
        type: 'update-status',
        enabled,
        state: 'current',
        place: { kind: 'linux', path, writable: false, reason: 'not-appimage' }
      })
    const PACKAGE =
      'This copy of Capy was installed from a .deb or .rpm package: to update it, install the newer package from capy.ciranda.dev.'

    const subs = () => [...document.querySelectorAll('.set-item__sub')].map((s) => s.textContent)
    const apply = () =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Restart to update')
    const auto = () => document.querySelector('[data-fact="auto"]').parentNode

    copy(appPath({ env: {}, resourcesPath: '/usr/lib/capy/resources' }), false)
    await app.settle(20)
    t.is(say().textContent, PACKAGE)
    t.ok(say().classList.contains('update-facts__say--ok'), 'the way it updates, not a warning')
    t.ok(subs().includes(PACKAGE), 'and the update row says it too')
    t.ok(apply().hidden, 'with nothing to restart')
    t.ok(auto().hidden, 'and no restart by itself')
    t.absent(document.body.textContent.includes('Updates are off in this copy of Capy.'))

    copy(appPath({ env: {}, resourcesPath: '/home/ana/Capy-linux-x64/resources' }), false)
    await app.settle(20)
    t.is(
      say().textContent,
      'This copy of Capy wasn’t installed as an AppImage, so it can’t swap itself.'
    )
    t.ok(say().classList.contains('update-facts__say--warn'), 'a copy elsewhere is still warned')

    app.frame({
      type: 'update-status',
      enabled: false,
      state: 'current',
      place: { kind: 'snap', path: '/snap/capy/12', writable: false, reason: 'store' }
    })
    await app.settle(20)
    t.is(say().textContent, 'This copy of Capy updates through the Snap Store’s beta channel.')
    t.ok(say().classList.contains('update-facts__say--ok'), 'a snap is not warned either')
    t.ok(auto().hidden, 'and its store restarts it, not Capy')
  }
)
