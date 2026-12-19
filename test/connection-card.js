// 16v: "Your connection" in the lobby, its Test button and your card while you're alone in a call,
// from what the worker's test that looks like a call counted (capy-worker's quality.js ofProbe on
// recorded readings): the word, one plain line on what to expect and what to change, and a
// Details line with only what was measured. Nothing measured: no verdict, and the line says what
// the network itself knows. The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const ROOM = 'e'.repeat(64)
const NEED = 662272 // bits a second of the call's datagrams (probe.js needOf)

// Readings as the worker's test counted them on such links (capy-worker test/quality.js)
const RECORDED = {
  good: { lost: 0, jitter: 3, rate: 662000, need: NEED, holds: 'video', rtt: 38, relayed: false },
  lossy: {
    lost: 5.1,
    jitter: 4,
    rate: 628500,
    need: NEED,
    holds: 'video',
    rtt: 40,
    relayed: false
  },
  narrow: {
    lost: 1.5,
    jitter: 30,
    rate: 400000,
    need: NEED,
    holds: 'lower',
    rtt: 90,
    relayed: true
  },
  thin: { lost: 2.5, jitter: 70, rate: 90000, need: NEED, holds: 'voice', rtt: 140, relayed: false }
}
const probeOf = (readings, more = {}) => ({
  online: readings.length,
  asked: readings.length,
  answered: readings.length,
  refused: 0,
  readings,
  links: [],
  ...more
})

test('should word the test before a call as it measured it (16v)', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const { ofProbe } = require('capy-worker/lib/quality')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const card = await app.load('js/views/call/connection.js')
  const read = (probe, more = {}) =>
    card.fromTest({ ...ofProbe({ probe, status: 'good', nat: 'consistent', ...more }) })

  const good = read(probeOf([RECORDED.good]))
  t.is(card.wordOf(good.level, good), 'Good', 'a good line says Good')
  t.is(card.explainLobby(good), 'Direct to people here. Voice and video should be smooth.')
  t.is(
    card.detailsOf(good),
    'Loss 0% · Jitter 3 ms · 0.66 Mbps · Round trip 38 ms · Direct',
    'and the curious see what it measured'
  )
  t.is(card.explain(good, { me: true }), card.explainLobby(good), 'your card alone says the same')

  const lossy = read(probeOf([RECORDED.lossy]))
  t.is(card.wordOf(lossy.level, lossy), 'Poor', 'a link that drops 5% says Poor')
  t.is(
    card.explainLobby(lossy),
    'Too much got lost: video will freeze and voices may cut out. Turn the camera off.'
  )
  t.ok(card.detailsOf(lossy).startsWith('Loss 5.1% · '))

  const narrow = read(probeOf([RECORDED.narrow]))
  t.is(card.wordOf(narrow.level, narrow), 'So-so')
  t.is(
    card.explainLobby(narrow),
    'Not all of the video got through: the call will send it at a lower quality.'
  )
  t.ok(card.detailsOf(narrow).endsWith('0.4 Mbps · Round trip 90 ms · Relay'))

  const thin = read(probeOf([RECORDED.thin]))
  t.is(card.explainLobby(thin), 'Only voice gets through: turn the camera off.')
  const both = read(probeOf([RECORDED.good, RECORDED.narrow]))
  t.ok(card.detailsOf(both).endsWith(' · Direct and relay'), 'some links through a relay')

  // Nothing measured: no verdict, and what the network itself knows
  const alone = read(probeOf([]))
  t.is(alone.level, null)
  t.is(card.wordOf(alone.level, alone), 'Not tested', 'not a level it didn’t measure')
  t.is(
    card.explainLobby(alone),
    'Nobody here to test with. Your network lets direct links through.'
  )
  t.is(card.detailsOf(alone), '', 'and no Details')
  const random = read(probeOf([]), { nat: 'random' })
  t.is(
    card.explainLobby(random),
    'Nobody here to test with. Your network may need a relay for calls.'
  )
  t.is(card.explainLobby(read(probeOf([]), { nat: null })), 'Nobody here to test with yet.')
  const old = read(
    probeOf([], { online: 1, asked: 1, answered: 0, links: [{ rtt: 90, relayed: true }] })
  )
  t.is(card.explainLobby(old), 'People here have an older Capy, so no call could be tested.')
  t.is(card.detailsOf(old), 'Round trip 90 ms · Relay', 'what their connection measures')
  const busy = read(probeOf([], { asked: 1, refused: 1 }))
  t.is(card.explainLobby(busy), 'People here couldn’t take a test just now. Try again soon.')
  const offline = read(null, { status: 'offline' })
  t.is(card.wordOf(offline.level, offline), 'Poor')
  t.is(card.explainLobby(offline), 'Capy can’t reach the network. Check your connection.')

  // What a window can't read is no reading, and never a number made up
  t.is(card.fromTest('nope'), null)
  const odd = card.fromTest({ level: 'great', lost: 'a', holds: 5, route: 'moon', nat: 1 })
  t.is(odd.level, null)
  t.is(odd.lost, null)
  t.is(odd.holds, null)
  t.is(odd.route, null)
  t.is(card.detailsOf(odd), '')
  t.is(card.detailsOf(null), '')
  t.is(card.detailsOf({ level: 'good', rtt: 40 }), '', 'a call’s link has no Details')
  t.is(card.wordOf(null), 'Checking', 'nothing known yet')
  t.is(card.explainLobby(null), 'Measuring the connection…')
})

test(
  'should send the call’s own rates and draw the reading in place (16v)',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js')
    const { ofProbe } = require('capy-worker/lib/quality')
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    t.teardown(() => {
      console.log = quiet
      app.close()
    })
    const sentOf = (type) =>
      app.ipc.sent
        .map(({ data }) => {
          try {
            return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
          } catch {
            return null
          }
        })
        .filter((message) => message?.type === type)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    const { createLobbyCard } = await app.load('js/views/call/connection.js')
    const lobby = createLobbyCard(ROOM)
    document.body.append(lobby.element)
    await app.settle(20)
    const [asked] = sentOf('test-connection')
    t.is(asked.roomId, ROOM)
    t.alike(
      asked.shape,
      { audio: 32000, video: 600000, start: 300000, min: 150000, fps: 24 },
      'the voice’s bitrate and the camera’s ladder, as this window sends them'
    )
    t.absent('fresh' in asked, 'the lobby asks for a fresh test')
    const button = lobby.element.querySelector('.conn-lobby__test')
    t.ok(button.disabled, 'Testing… while it runs')

    const answer = (probe, more = {}) =>
      app.frame({
        type: 'connection-test',
        ref: sentOf('test-connection').at(-1).ref,
        roomId: ROOM,
        ...ofProbe({ probe, status: 'good', nat: 'consistent', ...more })
      })
    answer(probeOf([RECORDED.good]))
    await app.settle(20)
    const word = () => lobby.element.querySelector('.conn-lobby__word').textContent
    const line = () => lobby.element.querySelector('.conn-lobby__line').textContent
    const details = lobby.element.querySelector('.conn-lobby__details')
    const facts = () => lobby.element.querySelector('.conn-lobby__facts').textContent
    t.is(word(), 'Good')
    t.is(lobby.element.dataset.level, 'good')
    t.is(lobby.element.dataset.source, 'peers')
    t.is(line(), 'Direct to people here. Voice and video should be smooth.')
    t.is(facts(), 'Loss 0% · Jitter 3 ms · 0.66 Mbps · Round trip 38 ms · Direct')
    t.absent(details.classList.contains('is-empty'), 'the Details line shows')
    t.absent(button.disabled, 'Test can be pressed again')
    const children = lobby.element.children.length

    // Test again, alone now: nothing measured, the Details line keeps its room, empty
    button.click()
    await app.settle(20)
    answer(probeOf([]))
    await app.settle(20)
    t.is(word(), 'Not tested')
    t.is(lobby.element.dataset.level, 'none')
    t.is(lobby.element.dataset.source, 'none')
    t.is(line(), 'Nobody here to test with. Your network lets direct links through.')
    t.is(facts(), '')
    t.ok(details.classList.contains('is-empty'), 'hidden, its room kept')
    t.is(lobby.element.children.length, children, 'nothing came or went')
    lobby.close()
  }
)
