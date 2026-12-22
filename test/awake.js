const test = require('brittle')
const { init } = require('../electron/awake')

function setup() {
  const handlers = new Map()
  const ipc = { on: (name, fn) => handlers.set(name, fn) }
  const calls = []
  let next = 1
  const blocker = {
    start: (type) => {
      calls.push(['start', type])
      return next++
    },
    stop: (id) => calls.push(['stop', id])
  }
  const app = { sender: 'app' }
  const awake = init({ ipc, blocker, fromApp: (evt) => evt === app })
  const say = (on, from = app) => handlers.get('call:awake')(from, on)
  return { awake, calls, say }
}

test('a call with video keeps the display on once, and lets it go when it ends', (t) => {
  const { calls, say } = setup()
  say(true)
  say(true)
  t.alike(calls, [['start', 'prevent-display-sleep']], 'one blocker however often it is asked')
  say(false)
  say(false)
  t.alike(calls.slice(1), [['stop', 1]], 'released once')
  say(true, { sender: 'another page' })
  t.is(calls.length, 2, 'only the app asks')
  say('yes')
  t.is(calls.length, 2, 'only true turns it on')
})

test('a window that reloads, crashes or closes lets the display sleep again', (t) => {
  for (const event of ['closed', 'contents:did-start-loading', 'contents:render-process-gone']) {
    const { awake, calls, say } = setup()
    const handlers = new Map()
    const win = {
      on: (name, fn) => handlers.set(name, fn),
      webContents: { on: (name, fn) => handlers.set('contents:' + name, fn) }
    }
    awake.watch(win)
    say(true)
    handlers.get(event)()
    t.alike(
      calls,
      [
        ['start', 'prevent-display-sleep'],
        ['stop', 1]
      ],
      event
    )
  }
})
