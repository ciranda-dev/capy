const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const HOUR = 60 * 60 * 1000

async function start(t, me = {}) {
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
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '', clears: 0, ...me }
  })
  await app.settle(1300)
  app.frame({ type: 'status', status: 'active', until: 0, now: 'active', meeting: false })
  await app.settle(20)
  return { app, sent }
}

test('should set a status with an emoji and a time it clears', { skip: isBare }, async (t) => {
  const { app, sent } = await start(t)
  document.querySelector('.side__me-status').click()
  await app.settle(20)
  const note = () => document.querySelector('.modal-dialog--status .status-note')
  t.ok(note(), 'the status picker opens with a status message on top')
  const save = () => note().querySelector('.status-note__actions .btn--primary')
  t.ok(save().disabled, 'nothing to save yet')
  const suggestions = [...note().querySelectorAll('.status-note__suggestion')]
  t.alike(
    suggestions.map((row) => row.querySelector('.status-note__suggestion-text').textContent),
    ['In a meeting', 'Commuting', 'Out sick', 'On vacation', 'Working remotely']
  )

  suggestions[1].click()
  await app.settle(20)
  t.is(note().querySelector('.input__control').value, 'Commuting', 'a suggestion fills the field')
  t.ok(note().querySelector('.status-note__suggest').hidden, 'and the suggestions go')
  save().click()
  await app.settle(20)
  const [commuting] = sent('set-profile')
  t.alike([commuting.name, commuting.look, commuting.status], ['Ana', 1, '🚌 Commuting'])
  t.ok(Math.abs(commuting.clears - (Date.now() + HOUR / 2)) < 5000, 'it clears in 30 minutes')
  app.frame({
    type: 'identity',
    state: 'ready',
    me: {
      key: ME,
      tag: 'aaaa',
      name: 'Ana',
      look: 1,
      status: '🚌 Commuting',
      clears: commuting.clears
    }
  })
  await app.settle(20)
  t.absent(document.querySelector('.modal-dialog--status'), 'saved, the picker closes')
  t.is(
    document.querySelector('.side__me-meta--status')?.textContent,
    '🚌 Commuting',
    'your status under your name'
  )

  document.querySelector('.side__me-status').click()
  await app.settle(20)
  t.is(note().querySelector('.status-note__face').textContent, '🚌', 'the emoji is kept apart')
  t.is(note().querySelector('.input__control').value, 'Commuting')
  t.ok(
    note().querySelector('.status-note__when').textContent.startsWith('Until '),
    'and when it clears'
  )
  note().querySelector('.status-note__wipe').click()
  await app.settle(20)
  save().click()
  await app.settle(20)
  t.alike(
    sent('set-profile').at(-1),
    { type: 'set-profile', name: 'Ana', look: 1, status: '', clears: 0 },
    'clearing it says no status and no time'
  )
  t.is(app.uncaught.length, 0)
})

test(
  'should show In a meeting for someone with no status of their own',
  { skip: isBare },
  async (t) => {
    const { app } = await start(t)
    app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
    const me = {
      key: ME,
      name: 'Ana',
      tag: 'aaaa',
      look: 1,
      me: true,
      owner: true,
      role: 'owner',
      status: ''
    }
    const rory = {
      key: BO,
      name: 'Rory',
      tag: 'bbbb',
      look: 0,
      online: true,
      presence: 'active',
      status: '',
      meeting: true
    }
    app.frame({ type: 'members', roomId: ROOM, members: [me, rory] })
    await app.settle(50)
    const status = await app.load('js/status.js')
    t.is(status.shownStatus(rory), '📅 In a meeting', 'a call or an event of theirs')
    t.is(
      status.shownStatus({ ...rory, status: '🌴 On vacation' }),
      '🌴 On vacation',
      'their own status wins'
    )
    t.is(status.shownStatus({ ...rory, meeting: false }), '')
    t.alike(status.splitStatus('🧑‍💻 Deep work'), { emoji: '🧑‍💻', text: 'Deep work' })
    t.alike(status.splitStatus('Deep work'), { emoji: '', text: 'Deep work' })

    const sunday = new Date(2026, 11, 27, 10, 0)
    const end = new Date(status.clearsAt('week', sunday))
    t.alike([end.getDate(), end.getHours()], [27, 23], 'this week ends on Sunday night')
    const monday = new Date(status.clearsAt('week', new Date(2026, 11, 21, 9, 0)))
    t.is(monday.getDate(), 27)
    t.is(status.clearsAt('never'), 0)
    t.is(app.uncaught.length, 0)
  }
)

test(
  'should show your short key and the version under your name once your status has run out',
  { skip: isBare },
  async (t) => {
    const { app } = await start(t, { status: '🚌 Commuting', clears: Date.now() - 1000 })
    const meta = () => document.querySelector('.side__me .side__me-meta')
    t.is(meta().textContent, '#aaaa · v0.0.0', 'a status that ran out is not shown')
    app.frame({
      type: 'identity',
      state: 'ready',
      me: {
        key: ME,
        tag: 'aaaa',
        name: 'Ana',
        look: 1,
        status: '🚌 Commuting',
        clears: Date.now() + HOUR
      }
    })
    await app.settle(20)
    t.is(meta().textContent, '🚌 Commuting', 'a status still running takes its place')
    t.is(app.uncaught.length, 0)
  }
)

test('should not show a status that ran out in Settings → Profile', { skip: isBare }, async (t) => {
  const { app } = await start(t, { status: '🚌 Commuting', clears: Date.now() - 1000 })
  document.querySelector('.side__me-btn').click()
  await app.settle(50)
  t.is(document.querySelector('.profile-hero .set-hero__lede')?.textContent, 'No status yet')
  t.is(document.querySelector('.profile-status__text')?.textContent, 'No status yet')
  t.is(app.uncaught.length, 0)
})
