const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = '7'.repeat(64)
const NOW = 1766000000000
const id = (n) => '00176000000000' + n + '-0a0b0c0d'

async function start(t) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  let app = null
  t.teardown(() => {
    console.log = quiet
    app?.close()
  })
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  app = await boot()
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({
    type: 'rooms',
    rooms: [{ id: ROOM, name: 'Team', invite: 'i'.repeat(106), info: { at: 2 } }]
  })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, online: true },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: true }
    ]
  })
  app.frame({ type: 'messages', roomId: ROOM, messages: [] })
  await app.settle(40)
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
  const all = (selector) => [...document.querySelectorAll('#pane-chat ' + selector)]
  const bubbles = (n) => all('.bubble').filter((bubble) => bubble.dataset.id === id(n))
  const sending = () => all('.bubble--files.is-sending')
  const files = await app.load('js/views/chat/files.js')
  const { roomFor } = await app.load('js/views/chat/state.js')
  const sentNext = async (type, before) => {
    for (let i = 0; i < 200 && sentOf(type).length === before; i++) await app.settle(5)
    const sent = sentOf(type)
    if (sent.length === before) throw new Error('no ' + type + ' was sent')
    return sent.at(-1)
  }
  const sendFile = async (name) => {
    const adds = sentOf('file-add').length
    const added = sentOf('add-files').length
    files.sendFiles(roomFor(ROOM), [{ path: '/tmp/' + name, name, size: 4, type: 'text/plain' }])
    const { ref } = await sentNext('file-add', adds)
    app.frame({ type: 'file-done', roomId: ROOM, ref, file: { name, type: 'text/plain', size: 4 } })
    return (await sentNext('add-files', added)).ref
  }
  const record = (n, more) => ({
    id: id(n),
    from: ME,
    mine: true,
    at: NOW + n,
    text: '',
    sealed: true,
    ...more
  })
  return { app, sentOf, all, bubbles, sending, sendFile, record }
}

test('a text has no sending row: its record is the one row', { skip: isBare }, async (t) => {
  const c = await start(t)
  const form = document.querySelector('#pane-chat form.composer:not(.composer--thread)')
  const input = form.querySelector('.composer__input')
  input.value = 'hello'
  input.dispatchEvent(new window.Event('input'))
  form.dispatchEvent(new window.Event('submit', { cancelable: true }))
  await c.app.settle(10)
  t.is(c.sentOf('add-message').length, 1)
  t.is(c.sentOf('add-message')[0].text, 'hello')
  t.is(c.all('.bubble').length, 0, 'nothing drawn before the record')
  for (let i = 0; i < 2; i++) {
    c.app.frame({ type: 'messages', roomId: ROOM, messages: [c.record(1, { text: 'hello' })] })
    await c.app.settle(10)
  }
  t.is(c.bubbles(1).length, 1)
  t.is(c.all('.bubble').length, 1)
  t.alike(c.app.uncaught, [], 'nothing thrown')
  t.alike(c.app.reported, [], 'nothing reported')
})

test('files: the record landing before the answer leaves one row', { skip: isBare }, async (t) => {
  const c = await start(t)
  const ref = await c.sendFile('a.txt')
  t.is(c.sending().length, 1, 'the sending row')
  const files = [{ name: 'a.txt', type: 'text/plain', size: 4 }]
  c.app.frame({ type: 'messages', roomId: ROOM, messages: [c.record(1, { files })] })
  await c.app.settle(10)
  t.is(
    c.sending().length,
    1,
    'a files row has no text to pair by: until its answer it is drawn beside the record'
  )
  c.app.frame({ type: 'files-added', roomId: ROOM, ref, messageId: id(1) })
  await c.app.settle(10)
  t.is(c.sending().length, 0, 'the answer takes the sending row away')
  t.is(c.bubbles(1).length, 1)
  t.alike(c.app.uncaught, [], 'nothing thrown')
  t.alike(c.app.reported, [], 'nothing reported')
})

test(
  'files: the answer before the record keeps the sending row until it lands',
  { skip: isBare },
  async (t) => {
    const c = await start(t)
    const ref = await c.sendFile('b.txt')
    c.app.frame({ type: 'files-added', roomId: ROOM, ref, messageId: id(2) })
    await c.app.settle(10)
    t.is(c.sending().length, 1, 'still there while its record is not')
    const files = [{ name: 'b.txt', type: 'text/plain', size: 4 }]
    c.app.frame({ type: 'messages', roomId: ROOM, messages: [c.record(2, { files })] })
    await c.app.settle(10)
    t.is(c.sending().length, 0)
    t.is(c.bubbles(2).length, 1)
    t.alike(c.app.uncaught, [], 'nothing thrown')
    t.alike(c.app.reported, [], 'nothing reported')
  }
)

test(
  'a voice message, an edit and a reaction: one row each, changed in place',
  { skip: isBare },
  async (t) => {
    const c = await start(t)
    c.app.frame({
      type: 'messages',
      roomId: ROOM,
      messages: [c.record(3, { clip: true, voice: true }), c.record(4, { text: 'draft' })]
    })
    await c.app.settle(10)
    c.app.frame({
      type: 'messages-changed',
      roomId: ROOM,
      messages: [c.record(4, { text: 'final', edited: { at: NOW, n: 1 } })]
    })
    const reactions = { [id(4)]: [{ emoji: '👍', count: 1, keys: [ME], mine: true }] }
    for (let i = 0; i < 2; i++) c.app.frame({ type: 'reactions', roomId: ROOM, reactions })
    await c.app.settle(10)
    t.is(c.bubbles(3).length, 1, 'the voice message')
    t.is(c.bubbles(4).length, 1, 'the edited message')
    t.ok(c.bubbles(4)[0].textContent.includes('final'))
    t.is(c.all('.reaction__count').length, 1, 'one chip')
    t.is(c.sending().length, 0)
    t.alike(c.app.uncaught, [], 'nothing thrown')
    t.alike(c.app.reported, [], 'nothing reported')
  }
)
