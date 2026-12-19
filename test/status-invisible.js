// Invisible, the fourth status. The picker offers it with the line that says what it does and how
// long it lasts; your own avatar wears its hollow dot; Settings → Privacy's Online status is its
// lasting form and follows it; and a device whose old Online status switch was off takes Invisible
// once, the switch going back on only after the worker says Invisible is on. The whole renderer,
// booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const HOUR = 60 * 60 * 1000
const LINE =
  'Others see you as not connected, with no typing or Seen. Your messages still go, and joining a call shows you in it'

async function start(t) {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const sent = (type) =>
    app.ipc.sent
      .map(({ data }) => {
        try {
          return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
        } catch {
          return null
        }
      })
      .filter((message) => message?.type === type)
  const status = (state, until = 0) =>
    app.frame({ type: 'status', status: state, until, now: state })
  const signIn = () =>
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
  return { app, sent, status, signIn }
}

test(
  'should offer Invisible in the picker, with how long it lasts',
  { skip: isBare },
  async (t) => {
    const { app, sent, status, signIn } = await start(t)
    signIn()
    await app.settle(1300)
    status('active')
    await app.settle(20)

    document.querySelector('.side__me-status').click()
    await app.settle(20)
    const picker = () => document.querySelector('.modal-dialog--status')
    t.ok(picker(), 'the picker opens')
    const rows = () => [...picker().querySelectorAll('.status-row')]
    const names = rows().map((row) => row.querySelector('.status-row__name').textContent)
    t.alike(names, ['Active', 'Away', 'Busy', 'Invisible'], 'Invisible is the fourth status')
    const invisible = rows()[3]
    t.is(
      invisible.querySelector('.status-row__line').textContent,
      LINE,
      'its line says what it does'
    )
    t.ok(
      invisible.querySelector('.status-row__dot').classList.contains('status-row__dot--invisible'),
      'its face wears the hollow dot'
    )
    t.is(invisible.getAttribute('aria-checked'), 'false')

    invisible.click()
    t.alike(
      sent('set-status').map(({ status, until }) => ({ status, until })),
      [{ status: 'invisible', until: 0 }],
      'picked, until you change it'
    )

    // The worker says Invisible is on: checked, with Lasts in its block
    status('invisible')
    await app.settle(20)
    t.is(rows()[3].getAttribute('aria-checked'), 'true', 'checked once the worker says so')
    const lasts = picker().querySelector('.is-on .status-lasts')
    t.ok(lasts && !lasts.hidden, 'Lasts shows under it')
    const choices = [...lasts.querySelectorAll('.status-seg__item')]
    t.alike(
      choices.map((choice) => choice.textContent),
      ['Until I change it', 'For 1 hour', 'Until tomorrow']
    )
    t.is(choices[0].getAttribute('aria-checked'), 'true', 'until you change it, as picked')
    choices[1].click()
    const [, hour] = sent('set-status')
    t.is(hour.status, 'invisible')
    t.ok(Math.abs(hour.until - (Date.now() + HOUR)) < 5000, 'for an hour')

    // Your own avatar wears it, named, for the eye and the screen reader
    const dot = document.querySelector('.side__me-status .avatar__online')
    t.ok(dot.classList.contains('avatar__online--invisible'), 'the hollow dot on your avatar')
    t.is(dot.getAttribute('aria-label'), 'Invisible')
    t.is(app.uncaught.length, 0)
  }
)

test('should keep Online status and Invisible as one truth', { skip: isBare }, async (t) => {
  const { app, sent, status, signIn } = await start(t)
  signIn()
  await app.settle(1300)
  status('active')
  await app.settle(20)

  const privacy = await app.load('js/views/settings/privacy.js')
  const root = document.createElement('div')
  document.body.append(root)
  privacy.render(root)
  const item = [...root.querySelectorAll('.set-item')].find(
    (row) => row.querySelector('.set-item__name').textContent === 'Online status'
  )
  t.ok(item, 'the Online status row')
  const toggle = item.querySelector('.switch')
  const sub = () => item.querySelector('.set-item__sub').textContent
  t.is(toggle.getAttribute('aria-checked'), 'true', 'on while you show')
  t.is(
    sub(),
    'Show when you are online. Off makes your status Invisible on every device of yours until you change it.'
  )

  toggle.click()
  t.alike(
    sent('set-status').map(({ status, until }) => ({ status, until })),
    [{ status: 'invisible', until: 0 }],
    'off is Invisible until you change it'
  )
  t.is(toggle.getAttribute('aria-checked'), 'true', 'nothing changes before the worker says so')

  // An Invisible picked in the picker, for a while, shows here as off too
  status('invisible', Date.now() + HOUR)
  await app.settle(20)
  t.is(toggle.getAttribute('aria-checked'), 'false')
  t.is(
    sub(),
    'Off: your status is Invisible on every device of yours, so others see you as not connected.'
  )
  toggle.click()
  t.alike(
    sent('set-status').at(-1),
    { type: 'set-status', status: 'active', until: 0 },
    'on is Active'
  )

  // Busy is shown: the switch is on
  status('busy')
  await app.settle(20)
  t.is(toggle.getAttribute('aria-checked'), 'true')
  t.is(app.uncaught.length, 0)
})

test(
  'should carry an old Online status switch that was off over to Invisible',
  { skip: isBare },
  async (t) => {
    const { app, sent, status, signIn } = await start(t)
    const settings = await app.load('js/settings.js')
    settings.set('online', false) // as an older device kept it
    await app.settle(20)
    t.is(sent('privacy').at(-1).online, false, 'the worker keeps this device hidden meanwhile')

    status('active') // the account opened, its status said, nobody signed in yet
    await app.settle(20)
    t.alike(sent('set-status'), [], 'nothing picked before the account is open')

    signIn()
    await app.settle(1300)
    t.alike(
      sent('set-status').map(({ status, until }) => ({ status, until })),
      [{ status: 'invisible', until: 0 }],
      'Invisible, until you change it'
    )
    status('active') // said again (a window that reloads): asked once
    await app.settle(20)
    t.is(sent('set-status').length, 1, 'asked once')
    t.is(settings.get('online'), false, 'the old switch stays off until Invisible is on')
    t.is(sent('privacy').at(-1).online, false)

    status('invisible')
    await app.settle(20)
    t.is(settings.get('online'), true, 'then it goes back on')
    t.is(sent('privacy').at(-1).online, true, 'the worker hears it after Invisible hides you')
    status('active')
    await app.settle(20)
    t.is(sent('set-status').length, 1, 'and nothing is carried over again')
    t.is(app.uncaught.length, 0)
  }
)
