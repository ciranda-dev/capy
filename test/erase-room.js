const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ROOM = 'e'.repeat(64)

test('should say why a room erased for everyone is still here', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js')
  const app = await boot()
  t.teardown(() => app.close())
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: 'a'.repeat(64), tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  const SAID = 'This room will be erased for everyone once it catches up, while Capy stays open'
  app.frame({ type: 'error', request: 'erase-room', roomId: ROOM, message: SAID })
  await app.settle(50)
  t.ok(
    [...document.querySelectorAll('.toast')].some((one) => one.textContent.includes(SAID)),
    'the worker’s reason shows'
  )
})
