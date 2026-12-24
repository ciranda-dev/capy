const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)

test(
  'Settings shows Organisations only when the extension has some, with each one and Create and Join',
  { skip: isBare },
  async (t) => {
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
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
    })
    await app.settle(1300)
    const events = await app.load('js/events.js')
    const { setSettingsItems } = await app.load('js/views/settings/organisations.js')
    const navRow = () =>
      [...document.querySelectorAll('.set-nav')].find(
        (row) => row.querySelector('.set-nav__name')?.textContent === 'Organisations'
      )

    events.emit('open-settings', { tab: 'profile' })
    await app.settle(50)
    t.ok(navRow().parentElement.hidden, 'in no organisation: nothing in Settings')

    const ran = []
    setSettingsItems(() => [
      {
        icon: 'layers',
        label: 'Acme',
        description: 'Owner',
        actions: [{ label: 'Open the admin console', run: () => ran.push('console') }]
      },
      { icon: 'users', label: 'Create an organisation', run: () => ran.push('create') },
      { icon: 'link', label: 'Join an organisation', run: () => ran.push('join') }
    ])
    events.emit('open-settings', { tab: 'organisations' })
    await app.settle(50)
    t.absent(navRow().parentElement.hidden, 'in one: Organisations shows')
    const pane = document.querySelector('.set-main')
    t.is(pane.querySelector('.set-item__name').textContent, 'Acme')
    t.is(pane.querySelector('.set-item__sub').textContent, 'Owner')
    const labels = [...pane.querySelectorAll('button')].map((button) => button.textContent)
    t.alike(labels, ['Create an organisation', 'Join an organisation', 'Open the admin console'])
    for (const button of pane.querySelectorAll('button')) button.click()
    t.alike(ran, ['create', 'join', 'console'])
  }
)

test(
  'Settings › Organisations draws itself again when the organisations change, with nothing clicked',
  { skip: isBare },
  async (t) => {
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
      me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true }
    })
    await app.settle(1300)
    const events = await app.load('js/events.js')
    const router = await app.load('js/router.js')
    const bus = await app.load('js/bus.js')
    const { setSettingsItems } = await app.load('js/views/settings/organisations.js')
    const navRow = () =>
      [...document.querySelectorAll('.set-nav')].find(
        (row) => row.querySelector('.set-nav__name')?.textContent === 'Organisations'
      )
    const active = () => document.querySelector('.set-nav--active .set-nav__name').textContent
    // as the extension: its store hears the push after the page did, and nothing shows until one is listed
    let list = []
    bus.on('orgs', ({ orgs }) => (list = orgs))
    setSettingsItems(() =>
      list.length > 0
        ? [
            ...list.map((org) => ({
              icon: 'layers',
              label: org.name,
              description: org.role ? 'Owner' : 'Joining…',
              actions: org.role ? [{ label: 'Open the admin console', run: () => {} }] : []
            })),
            { icon: 'users', label: 'Create an organisation', run: () => {} }
          ]
        : []
    )
    const orgs = (role) => ({
      type: 'orgs',
      orgs: [{ id: 'a', name: 'Acme', role, writable: !!role }]
    })
    events.emit('open-settings', { tab: 'profile' })
    await app.settle(50)
    t.ok(navRow().parentElement.hidden, 'in none yet: nothing in Settings')
    app.frame(orgs(null))
    await app.settle(50)
    t.absent(
      navRow().parentElement.hidden,
      'the first one shows Organisations, Settings open as it was'
    )

    events.emit('open-settings', { tab: 'organisations' })
    await app.settle(50)
    const pane = document.querySelector('.set-main')
    t.is(pane.querySelector('.set-item__sub').textContent, 'Joining…')
    app.frame(orgs('owner'))
    await app.settle(50)
    t.is(
      pane.querySelector('.set-item__sub').textContent,
      'Owner',
      'the push redraws the open page'
    )
    const opener = [...pane.querySelectorAll('button')].find(
      (b) => b.textContent === 'Open the admin console'
    )
    t.ok(opener, 'with what the organisation now offers')

    const privacy = await app.load('js/privacy.js')
    const title = () => pane.querySelector('.set-item__name > span').textContent
    privacy.toggle()
    await app.settle(50)
    t.absent(title().includes('Acme'), 'the privacy screen hides its name')
    privacy.toggle()
    await app.settle(50)
    t.is(title(), 'Acme')

    opener.focus()
    app.frame(orgs('owner'))
    app.frame({ type: 'org', orgId: 'a', name: 'Acme' })
    await app.settle(50)
    t.ok(pane.contains(opener), 'a push that changes nothing here keeps the page')
    t.is(document.activeElement, opener, 'and the focus on it')

    app.frame({ type: 'orgs', orgs: [] })
    await app.settle(50)
    t.ok(navRow().parentElement.hidden, 'the last one gone: nothing in Settings')
    t.is(active(), 'Profile', 'and its emptied page gives way to the first one')

    app.frame(orgs('owner'))
    events.emit('open-settings', { tab: 'organisations' })
    await app.settle(50)
    router.go('main')
    app.frame({ type: 'orgs', orgs: [] })
    await app.settle(50)
    events.emit('open-settings', {})
    await app.settle(50)
    t.is(
      active(),
      'Profile',
      'gone while Settings was closed: it opens on the first page, not an empty one'
    )
  }
)
