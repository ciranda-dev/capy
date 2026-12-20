const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const ONE = '1'.repeat(64)
const TWO = '2'.repeat(64)
const GONE = '3'.repeat(64)
const NOW = Date.now()
const id = (n) => '00176000000000' + n + '-0a0b0c0d'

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
  const signIn = async () => {
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
  }
  const signOut = async () => {
    app.frame({ type: 'identity', state: 'none' })
    await app.settle(20)
  }
  const rooms = async () => {
    app.frame({
      type: 'rooms',
      rooms: [
        { id: ONE, name: 'One', invite: 'i'.repeat(106), info: { at: 2 } },
        { id: TWO, name: 'Two', invite: 'j'.repeat(106), info: { at: 1 } }
      ]
    })
    await app.settle(40)
  }
  const history = async (roomId) => {
    app.frame({
      type: 'messages',
      roomId,
      messages: [
        { id: id(1), from: ME, mine: true, at: NOW - 60000, text: 'Hi' },
        { id: id(2), from: 'b'.repeat(64), at: NOW - 50000, text: 'Lunch?' }
      ]
    })
    await app.settle(40)
  }
  const upcoming = async () => {
    app.frame({
      type: 'upcoming',
      ref: 'upcoming',
      items: [
        {
          roomId: ONE,
          meetingId: 'm1',
          occurrence: '2026-12-21',
          title: 'Standup',
          start: NOW + 3600000,
          end: NOW + 5400000,
          answer: 'yes'
        }
      ]
    })
    await app.settle(40)
  }
  const command = async (cmd) => {
    app.ipc.command(cmd)
    await app.settle(5)
  }
  const sentOf = (type) =>
    app.ipc.sent
      .map(({ data }) => {
        try {
          return JSON.parse(Buffer.from(data).toString())
        } catch {
          return null
        }
      })
      .filter((message) => message?.type === type)
  const { chat } = await app.load('js/views/chat/state.js')
  const settings = await app.load('js/settings.js')
  const detail = () => document.querySelector('.sched-detail__title')?.textContent ?? null
  return { app, signIn, signOut, rooms, history, upcoming, command, sentOf, chat, settings, detail }
}

test('a room command that comes before the rooms waits for them', { skip: isBare }, async (t) => {
  const { signIn, rooms, command, sentOf, chat } = await start(t)
  await signIn()
  await command({ type: 'open-room', roomId: TWO })
  await command({ type: 'reply', roomId: TWO, text: ' On my way ' })
  await command({ type: 'open-room', roomId: GONE })
  t.is(chat.current, null, 'no room opened yet')
  t.is(sentOf('add-message').length, 0, 'no reply sent yet')

  await rooms()
  t.is(chat.current?.id, TWO, 'the room asked for, not the first one')
  t.alike(sentOf('add-message'), [{ type: 'add-message', roomId: TWO, text: 'On my way' }])

  await rooms()
  t.is(chat.current?.id, TWO, 'a room not in the list is not kept for later')
  t.is(sentOf('add-message').length, 1, 'each once')
})

test('Mark as read waits for the room’s messages', { skip: isBare }, async (t) => {
  const { signIn, rooms, history, command, sentOf, settings } = await start(t)
  await signIn()
  await command({ type: 'mark-read', roomId: TWO, until: id(1) })
  await rooms()
  t.is(sentOf('read').length, 0, 'the rooms alone are not enough')
  await history(TWO)
  t.alike(sentOf('read'), [{ type: 'read', roomId: TWO, until: id(1) }])
  t.is(settings.get('lastRead')[TWO], id(1), 'up to the message the notification showed')
  await command({ type: 'mark-read', roomId: TWO })
  t.is(settings.get('lastRead')[TWO], id(2), 'with no message named, up to the newest')
})

test(
  'a decision opens once its room, then its decisions, are there',
  { skip: isBare },
  async (t) => {
    const { app, signIn, rooms, command, sentOf, chat } = await start(t)
    await signIn()
    await command({ type: 'open-panel', roomId: TWO, panel: 'decisions', callId: id(3) })
    t.is(sentOf('get-decisions').length, 0)
    await rooms()
    t.is(chat.current?.id, TWO)
    t.alike(sentOf('get-decisions').at(-1), { type: 'get-decisions', roomId: TWO })

    const group = (callId, filter, texts) => ({
      callId,
      filter,
      title: filter,
      decisions: texts.map((text, i) => ({ id: filter + i, text, by: ME, at: NOW }))
    })
    app.frame({
      type: 'decisions',
      roomId: TWO,
      groups: [
        group(id(3), 'monday', ['Ship on Friday']),
        group(id(4), 'tuesday', ['Hire', 'Move'])
      ],
      meetings: [
        { filter: 'monday', title: 'Monday sync', startedAt: NOW },
        { filter: 'tuesday', title: 'Tuesday sync', startedAt: NOW }
      ]
    })
    await app.settle(40)
    t.is(
      document.querySelector('.decisions__meeting-label')?.textContent,
      'Monday sync',
      'the call of the notification'
    )
  }
)

test('a meeting opens once the upcoming list is in', { skip: isBare }, async (t) => {
  const { signIn, rooms, upcoming, command, detail } = await start(t)
  await signIn()
  await rooms()
  await command({ type: 'open-meeting', roomId: ONE, meetingId: 'm1', occurrence: '2026-12-21' })
  await command({ type: 'open-meeting', roomId: ONE, meetingId: 'm2', occurrence: '2026-12-21' })
  t.is(detail(), null, 'nothing before the list')
  await upcoming()
  t.is(detail(), 'Standup', 'the meeting in the list opens')
})

test('a call or a meeting to join waits for its room and the list', { skip: isBare }, async (t) => {
  const { app, signIn, rooms, upcoming, command } = await start(t)
  const events = await app.load('js/events.js')
  const router = await app.load('js/router.js')
  const meetings = []
  events.on('open-call', (cmd) => cmd.meeting && meetings.push(cmd.meeting.meetingId))
  await signIn()
  await command({ type: 'open-call', roomId: TWO })
  await command({ type: 'join-meeting', roomId: ONE, meetingId: 'm1', occurrence: '2026-12-21' })
  t.not(router.currentPane(), 'call', 'no lobby before the rooms')
  await rooms()
  t.is(router.currentPane(), 'call', 'the lobby, once the rooms are in')
  t.alike(meetings, [], 'no meeting before the list')
  await upcoming()
  t.alike(meetings, ['m1'], 'the meeting, once the list is in')
})

test('a sign-out between the click and the load replays nothing', { skip: isBare }, async (t) => {
  const { signIn, signOut, rooms, history, upcoming, command, sentOf, chat, detail } =
    await start(t)
  await signIn()
  await command({ type: 'open-room', roomId: TWO })
  await command({ type: 'reply', roomId: TWO, text: 'Old' })
  await command({ type: 'mark-read', roomId: TWO })
  await command({ type: 'open-meeting', roomId: ONE, meetingId: 'm1', occurrence: '2026-12-21' })
  await signOut()
  await command({ type: 'reply', roomId: TWO, text: 'Signed out' })
  await command({ type: 'open-meeting', roomId: ONE, meetingId: 'm1', occurrence: '2026-12-21' })

  await signIn()
  await rooms()
  await history(TWO)
  await upcoming()
  t.is(chat.current?.id, ONE, 'the first room, as after any sign-in')
  t.is(sentOf('add-message').length, 0, 'no reply')
  t.is(sentOf('read').length, 0, 'nothing marked read')
  t.is(detail(), null, 'no meeting')
})

test('a slow start keeps the newest commands only', { skip: isBare }, async (t) => {
  const { signIn, rooms, command, sentOf } = await start(t)
  await signIn()
  for (let i = 0; i < 15; i++) await command({ type: 'reply', roomId: ONE, text: 'm' + i })
  await rooms()
  t.alike(
    sentOf('add-message').map((message) => message.text),
    ['m5', 'm6', 'm7', 'm8', 'm9', 'm10', 'm11', 'm12', 'm13', 'm14']
  )
})
