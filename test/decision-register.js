const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const GONE = 'f'.repeat(64)
const CALL = '001760850000000-0a1b2c3d'

function decode(data) {
  try {
    return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
  } catch {
    return null
  }
}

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
  const notified = []
  const sent = []
  window.bridge.notify = (options) => {
    sent.push(options)
    notified.push(options.body)
  }
  const signIn = (key = ME, name = 'Ana') =>
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key, tag: key.slice(0, 4), name, look: 1, status: '' }
    })
  const reviews = (roomId, list) => app.frame({ type: 'decision-reviews', roomId, reviews: list })
  const toAi = (t) =>
    app.ipc.sent
      .filter(({ worker }) => worker === '/workers/qvac.js')
      .map(({ data }) => decode(data))
      .filter((m) => m?.t === t)
  const fromAi = (message) => app.ipc.ai(new TextEncoder().encode(JSON.stringify(message)))
  const settings = await app.load('js/settings.js')
  const register = await app.load('js/decision-register.js')
  return { app, notified, sent, signIn, reviews, toAi, fromAi, settings, register }
}

const review = (id, text) => ({ callId: CALL, id, due: '2000-01-01', text })

test(
  'should keep asking Still true? after the identity is sent again, one at a time',
  { skip: isBare },
  async (t) => {
    const { app, notified, sent, signIn, reviews, settings } = await start(t)
    signIn()
    await app.settle(1300)
    reviews(ROOM, [review('d1', 'Ship on Friday'), review('d2', 'Hire in Lisbon')])
    await app.settle(5)
    t.alike(notified, ['Ship on Friday · a room'], 'one reminder at a time')
    t.alike(
      [sent[0].roomId, sent[0].panel, sent[0].callId],
      [ROOM, 'decisions', CALL],
      'its click opens the decision'
    )

    signIn(ME, 'Ana Maria')
    await app.settle(5)
    reviews(GONE, [])
    await app.settle(5)
    t.alike(
      notified,
      ['Ship on Friday · a room', 'Hire in Lisbon · a room'],
      'a profile edit keeps what waits'
    )

    reviews(ROOM, [review('d2', 'Hire in Lisbon')])
    await app.settle(5)
    t.alike(
      settings.get('stillTrueAsked')[ME],
      [ROOM + '/' + CALL + '/d2/2000-01-01'],
      'a question no longer waiting is forgotten'
    )

    signIn(OTHER, 'Bo')
    await app.settle(5)
    reviews(GONE, [])
    await app.settle(5)
    t.is(notified.length, 2, 'another account starts with nothing waiting')
  }
)

test(
  'should not remind for a room left, nor with no one signed in',
  { skip: isBare },
  async (t) => {
    const { app, notified, signIn, reviews, settings } = await start(t)
    reviews(ROOM, [review('d1', 'Ship on Friday')])
    reviews(ROOM, [review('d1', 'Ship on Friday')])
    await app.settle(5)
    t.is(notified.length, 0, 'no reminder with no one signed in')

    signIn()
    await app.settle(1300)
    reviews(ROOM, [review('d1', 'Ship on Friday'), review('d2', 'Hire in Lisbon')])
    await app.settle(5)
    t.is(notified.length, 1)
    settings.set('decisionConflicts', { [ME]: { [ROOM + '/' + CALL + '/d1']: [] } })
    app.frame({ type: 'room-left', roomId: ROOM })
    await app.settle(5)
    reviews(GONE, [])
    await app.settle(5)
    t.is(notified.length, 1, 'a room left reminds no more')
    t.alike(settings.get('stillTrueAsked')[ME], [], 'and what was asked there is forgotten')
    t.alike(settings.get('decisionConflicts')[ME], {}, 'with its conflicts')

    reviews(ROOM, [review('d2', 'Hire in Lisbon')])
    app.frame({ type: 'rooms', rooms: [{ id: GONE, name: 'Other', invite: 'invite', info: {} }] })
    await app.settle(5)
    t.is(notified.length, 2)
    reviews(GONE, [])
    await app.settle(5)
    t.is(notified.length, 2, 'a room no longer listed reminds no more')
  }
)

test(
  'should keep only the newest related answer, and forget conflicts of withdrawn decisions',
  { skip: isBare },
  async (t) => {
    const { app, signIn, toAi, fromAi, register } = await start(t)
    signIn()
    await app.settle(1300)
    const others = [{ callId: CALL, id: 'd0', text: 'Ship on Monday', momentMs: 1 }]
    const written = (text) =>
      app.frame({ type: 'decision-written', roomId: ROOM, callId: CALL, id: 'd1', text, others })
    written('Ship on Friday')
    await app.settle(5)
    fromAi({
      t: 'status',
      asr: { downloaded: [] },
      llm: { downloaded: [] },
      embed: { model: 'EMBEDDINGGEMMA_300M_Q4_0', cached: true, downloaded: [] },
      memory: 16e9
    })
    await app.settle(5)
    const older = toAi('related').at(-1)
    written('Ship on Tuesday')
    await app.settle(5)
    const newer = toAi('related').at(-1)
    t.not(newer.id, older.id)
    fromAi({ t: 'related', id: newer.id, matches: [] })
    await app.settle(5)
    fromAi({ t: 'related', id: older.id, matches: [{ i: 0 }] })
    await app.settle(5)
    t.alike(register.conflictsOf(ROOM, CALL, 'd1'), [], 'an older answer does not come back')

    written('Ship on Sunday')
    await app.settle(5)
    fromAi({ t: 'related', id: toAi('related').at(-1).id, matches: [{ i: 0 }] })
    await app.settle(5)
    t.alike(register.conflictsOf(ROOM, CALL, 'd1'), others, 'the newest answer is kept')

    app.frame({
      type: 'decisions',
      roomId: ROOM,
      groups: [{ callId: CALL, decisions: [{ id: 'd1' }] }]
    })
    await app.settle(5)
    t.alike(register.conflictsOf(ROOM, CALL, 'd1'), others, 'kept while it stands')
    app.frame({ type: 'decisions', roomId: ROOM, groups: [], meetings: [] })
    await app.settle(5)
    t.alike(register.conflictsOf(ROOM, CALL, 'd1'), [], 'forgotten once withdrawn')
  }
)
