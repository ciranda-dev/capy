const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const PEOPLE = ['Bo', 'Cy', 'Di', 'Ed'].map((name, i) => ({
  key: String(i + 1).repeat(64),
  name,
  tag: name.toLowerCase(),
  look: i + 1,
  online: false
}))
const ROOM = '7'.repeat(64)
const MINUTE = 60 * 1000
const AT = new Date(2026, 11, 20, 14, 0).getTime()
let n = 0
const id = (at) => String(at).padStart(15, '0') + '-' + String(n++).padStart(8, '0')
const line = (fields) => ({ id: id(fields.at), text: '', verified: true, mine: false, ...fields })

async function start(t, messages) {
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
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 0, status: '' }
  })
  await app.settle(1300)
  app.frame({
    type: 'rooms',
    rooms: [{ id: ROOM, name: 'Team', invite: 'i'.repeat(106), info: { at: 2 } }]
  })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [{ key: ME, name: 'Ana', tag: 'aaaa', look: 0, me: true, online: true }, ...PEOPLE]
  })
  await app.settle(40)
  app.frame({ type: 'messages', roomId: ROOM, messages })
  await app.settle(40)
  const lines = () =>
    [...document.querySelectorAll('#pane-chat li.people-line')].map((li) =>
      li.querySelector('.people-line__body').lastChild.textContent.replace(/ · .*$/, '')
    )
  const preview = () => document.querySelector('#sidebar .room-row__preview')?.textContent.trim()
  return { app, lines, preview }
}

test(
  'joins close together are one line, and a message or a longer gap starts another',
  { skip: isBare },
  async (t) => {
    const [bo, cy, di, ed] = PEOPLE.map((person) => person.key)
    const { lines } = await start(t, [
      line({ from: bo, at: AT, joined: true }),
      line({ from: cy, at: AT + 10 * MINUTE, joined: true }),
      line({ from: di, at: AT + 20 * MINUTE + 1, joined: true }),
      { id: id(AT + 21 * MINUTE), from: ed, at: AT + 21 * MINUTE, text: 'hi', verified: true },
      line({ from: ed, at: AT + 22 * MINUTE, joined: true }),
      line({ from: bo, at: AT + 23 * MINUTE, left: true }),
      line({ from: cy, at: AT + 24 * MINUTE, removed: true }),
      line({ from: ME, at: AT + 25 * MINUTE, joined: true, mine: true })
    ])
    t.alike(lines(), ['Bo and Cy joined', 'Di joined', 'Ed joined', 'Bo left', 'Cy was removed'])
    t.is(
      document.querySelectorAll('#pane-chat .people-line__name').length,
      6,
      'each name opens a card'
    )
  }
)

test('four joins: two names and the others, which open every name', { skip: isBare }, async (t) => {
  const { app, lines, preview } = await start(
    t,
    PEOPLE.map((person, i) => line({ from: person.key, at: AT + i * MINUTE, joined: true }))
  )
  t.is(lines()[0], 'Bo, Cy and 2 others joined')
  t.is(preview(), 'Ed joined the room', 'the room list says it as the line does')
  const others = [...document.querySelectorAll('#pane-chat .people-line__name')].at(-1)
  others.click()
  await app.settle(10)
  t.is(lines()[0], 'Bo, Cy, Di and Ed joined')
  t.is(document.activeElement?.textContent, 'Di', 'the focus goes to the first name it showed')
})

test(
  'your own join is not a line, nor the room list’s last message',
  { skip: isBare },
  async (t) => {
    const { lines, preview } = await start(t, [
      line({ from: ME, at: AT, joined: true, mine: true })
    ])
    t.alike(lines(), [])
    t.is(preview(), 'No messages yet')
  }
)
