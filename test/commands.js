const test = require('brittle')
const { create } = require('../electron/commands')

function fakeWindow() {
  const sent = []
  const handlers = {}
  const contents = {
    send: (channel, message) => sent.push([channel, message]),
    on: (name, fn) => (handlers[name] = fn),
    emit: (name, event) => handlers[name]?.(event)
  }
  return { sent, contents, isDestroyed: () => false, webContents: contents }
}

const reload = { isMainFrame: true, isSameDocument: false }

test('a command waits for the window to say it is ready, then goes once', (t) => {
  let locked = false
  const win = fakeWindow()
  const commands = create({ getWindow: () => win, isLocked: () => locked })
  commands.send({ type: 'open-room', roomId: 'r1' })
  commands.send({ type: 'open-panel', roomId: 'r1', panel: 'decisions' })
  t.alike(win.sent, [], 'a window still loading gets nothing')
  commands.onReady(win.contents)
  t.alike(win.sent, [
    ['app:command', { type: 'open-room', roomId: 'r1' }],
    ['app:command', { type: 'open-panel', roomId: 'r1', panel: 'decisions' }]
  ])
  commands.onReady(win.contents)
  commands.send({ type: 'copy-invite' })
  t.is(win.sent.length, 3, 'each once, and a ready window gets the next at once')

  win.contents.emit('did-start-navigation', reload)
  commands.send({ type: 'new-room' })
  locked = true
  win.contents.emit('did-navigate')
  commands.onReady(win.contents)
  t.is(win.sent.length, 3, 'locked meanwhile: nothing goes')
})

test('only the page that loaded says it is ready', (t) => {
  const win = fakeWindow()
  const commands = create({ getWindow: () => win, isLocked: () => false })
  commands.onReady(win.contents)
  win.contents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
  win.contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
  commands.send({ type: 'copy-invite' })
  t.is(win.sent.length, 1, 'a frame inside, or a move within the page, changes nothing')

  win.contents.emit('did-start-navigation', reload)
  commands.send({ type: 'new-room' })
  commands.onReady(win.contents)
  t.is(win.sent.length, 1, 'the page going away says ready too late')
  win.contents.emit('did-navigate')
  commands.onReady(win.contents)
  t.alike(win.sent.at(-1), ['app:command', { type: 'new-room' }])
})

test('a command for a window that is gone goes nowhere', (t) => {
  let win = null
  const commands = create({ getWindow: () => win, isLocked: () => false })
  commands.send({ type: 'reply', roomId: 'r1', text: 'ok' })
  win = fakeWindow()
  commands.onReady(win.contents)
  t.alike(win.sent, [], 'no window then, nothing later')

  const old = fakeWindow()
  win = old
  commands.send({ type: 'open-settings' })
  win = fakeWindow()
  commands.onReady(win.contents)
  t.alike(win.sent, [], 'not what was meant for another window')
})
