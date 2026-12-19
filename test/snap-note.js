// 15.2: a snap of Capy whose microphone plug isn't connected says, over the composer, how to turn
// it on when a voice message can't open the microphone: Ubuntu's Settings → Apps → Capy, and the
// terminal's command behind a disclosure, with Copy. Only in a snap (main's snapctl answer), only
// while the plug is off, and only for a microphone that really didn't open. The whole renderer,
// booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const ROOM = 'e'.repeat(64)

test(
  'should say how to turn the microphone on, in a snap whose plug is off, and only then',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
    // the app's own console lines stay out of the test's output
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
    app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
    app.frame({
      type: 'members',
      roomId: ROOM,
      members: [{ key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true }]
    })
    await app.settle(20)

    const bridge = globalThis.bridge
    const asked = []
    let access = { name: 'capy', connected: [] }
    bridge.platform = 'linux'
    bridge.snapAccess = () => {
      asked.push(true)
      return Promise.resolve(access)
    }
    let failure = 'NotFoundError'
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(Object.assign(new Error('Requested device not found'), { name: failure }))

    const form = document.querySelector('.composer')
    const bar = () => document.querySelector('.composer__snap')
    const record = async () => {
      form.dispatchEvent(new Event('submit'))
      await app.settle(20)
    }
    t.ok(bar(), 'the composer has a place for it')
    t.ok(bar().hidden, 'nothing to say yet')

    await record()
    t.absent(bar().hidden, 'the note shows over the field')
    const text = bar().textContent
    t.ok(text.includes('Capy can’t use your microphone yet.'))
    t.ok(
      text.includes(
        'In Ubuntu’s Settings, go to Apps → Capy and turn on Record audio. Then quit Capy and open it again.'
      )
    )
    t.absent(text.includes('camera'), 'only what failed')
    const summary = bar().querySelector('.disclosure__summary')
    t.ok(summary.textContent.includes('Use the terminal instead'))
    t.is(summary.getAttribute('aria-expanded'), 'false', 'the terminal is behind it, shut')
    const codes = bar().querySelectorAll('.snap-note__code')
    t.is(codes.length, 1)
    t.is(codes[0].textContent, 'sudo snap connect capy:audio-record')
    t.is(codes[0].dir, 'ltr', 'a command reads left to right in Arabic too')
    t.ok(bar().querySelector('.snap-note__copy'), 'with Copy')

    bar().querySelector('.snap-note__close').click()
    await app.settle(5)
    t.ok(bar().hidden, 'Dismiss takes it away')

    access = { name: 'capy_beta', connected: [] }
    await record()
    t.is(
      bar().querySelector('.snap-note__code').textContent,
      'sudo snap connect capy_beta:audio-record',
      'a second install is named as snapd names it'
    )

    access = { name: 'capy', connected: ['audio-record'] }
    await record()
    t.ok(bar().hidden, 'the plug is on: something else is why, and the usual tip says so')

    access = { name: 'capy', connected: [] }
    failure = 'AbortError'
    await record()
    t.ok(bar().hidden, 'an error that isn’t a missing device: no note')

    failure = 'NotAllowedError'
    access = null
    await record()
    t.ok(bar().hidden, 'Linux, but not a snap: no note')

    const before = asked.length
    bridge.platform = 'darwin'
    access = { name: 'capy', connected: [] }
    await record()
    t.ok(bar().hidden, 'never on a Mac')
    t.is(asked.length, before, 'and main isn’t even asked')
  }
)
