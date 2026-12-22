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
