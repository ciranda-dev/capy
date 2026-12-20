const test = require('brittle')
const { create, MAX_WAITING, MAX_WAIT } = require('../electron/commands')

function fakeWindow() {
  const sent = []
  const handlers = {}
  const contents = {
    send: (channel, message) => sent.push([channel, message]),
    on: (name, fn) => (handlers[name] = fn),
    emit: (name, ...args) => handlers[name]?.(...args)
  }
  return { sent, contents, isDestroyed: () => false, webContents: contents }
}

function setup({ win = fakeWindow(), locked = () => false, now } = {}) {
  const at = { win, opened: 0 }
  const commands = create({
    getWindow: () => at.win,
    openWindow: () => {
      at.opened++
      at.win = fakeWindow()
    },
    isLocked: locked,
    now
  })
  return { at, commands }
}

const away = { isMainFrame: true, isSameDocument: false }
const types = (win) => win.sent.map(([, cmd]) => cmd.type)

test('a command waits for the window to say it is ready, then goes once', (t) => {
  let locked = false
  const { at, commands } = setup({ locked: () => locked })
  const win = at.win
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

  win.contents.emit('did-start-navigation', away)
  win.contents.emit('did-navigate')
  commands.send({ type: 'new-room' })
  locked = true
  commands.onReady(win.contents)
  t.is(win.sent.length, 3, 'locked meanwhile: nothing goes')
})

test('only the page that loaded takes commands', (t) => {
  const { at, commands } = setup()
  const win = at.win
  commands.onReady(win.contents)
  win.contents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
  win.contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
  commands.send({ type: 'copy-invite' })
  t.is(win.sent.length, 1, 'a frame inside, or a move within the page, changes nothing')

  win.contents.emit('did-start-navigation', away)
  commands.send({ type: 'new-room' })
  commands.onReady(win.contents)
  t.is(win.sent.length, 1, 'while the next page loads, the one going away gets nothing')
  win.contents.emit('did-navigate')
  win.contents.emit('did-stop-loading')
  t.is(win.sent.length, 1, 'the new page has not said it listens')
  commands.onReady(win.contents)
  t.alike(win.sent.at(-1), ['app:command', { type: 'new-room' }])

  win.contents.emit('did-start-navigation', away)
  commands.send({ type: 'open-settings' })
  win.contents.emit('did-stop-loading')
  t.alike(
    win.sent.at(-1),
    ['app:command', { type: 'open-settings' }],
    'a blocked one leaves the page'
  )

  win.contents.emit('render-process-gone')
  commands.send({ type: 'toggle-dnd' })
  t.is(win.sent.length, 3, 'a page that crashed takes nothing')
  win.contents.emit('did-start-navigation', away)
  win.contents.emit('did-navigate')
  win.contents.emit('did-stop-loading')
  commands.onReady(win.contents)
  t.alike(types(win).slice(3), ['toggle-dnd'], 'until it loads again')
})

test('with the window closed, a command opens one and waits for it', (t) => {
  const { at, commands } = setup({ win: null })
  commands.send({ type: 'reply', roomId: 'r1', text: 'ok' })
  commands.send({ type: 'mark-read', roomId: 'r1' })
  t.is(at.opened, 1, 'one window, for both')
  t.alike(at.win.sent, [], 'nothing before its page listens')
  commands.onReady(at.win.contents)
  t.alike(types(at.win), ['reply', 'mark-read'])
})

test('a closed window takes what waited for it along', (t) => {
  const { at, commands } = setup()
  commands.send({ type: 'open-settings' })
  at.win = null
  commands.send({ type: 'new-room' })
  t.is(at.opened, 1)
  commands.onReady(at.win.contents)
  t.alike(types(at.win), ['new-room'], 'not what was meant for the one that closed')
})

test('a reload that ends on an error page keeps nothing for later', (t) => {
  const { at, commands } = setup()
  const win = at.win
  commands.onReady(win.contents)
  win.contents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'file:///x', false)
  commands.send({ type: 'copy-invite' })
  t.is(win.sent.length, 1, 'a frame inside that fails changes nothing')

  win.contents.emit('did-start-navigation', away)
  commands.send({ type: 'open-room', roomId: 'r1' })
  win.contents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'file:///x', true)
  win.contents.emit('did-stop-loading')
  commands.send({ type: 'open-room', roomId: 'r2' })
  t.is(win.sent.length, 1, 'the error page gets nothing')
  t.is(at.opened, 0, 'and no other window opens')

  win.contents.emit('did-start-navigation', away)
  win.contents.emit('did-navigate')
  win.contents.emit('did-stop-loading')
  commands.onReady(win.contents)
  t.is(win.sent.length, 1, 'the page that loads next replays nothing from before')
  commands.send({ type: 'new-room' })
  t.alike(types(win), ['copy-invite', 'new-room'])
})

test('a slow page gets the newest commands only', (t) => {
  const { at, commands } = setup()
  for (let i = 0; i < MAX_WAITING + 5; i++) commands.send({ type: 'open-room', roomId: 'r' + i })
  commands.onReady(at.win.contents)
  t.is(at.win.sent.length, MAX_WAITING)
  t.is(at.win.sent[0][1].roomId, 'r5', 'the oldest go')
  t.is(at.win.sent.at(-1)[1].roomId, 'r' + (MAX_WAITING + 4))
})

test('a command that waited too long, behind a lock screen say, goes nowhere', (t) => {
  let clock = 1000
  const { at, commands } = setup({ now: () => clock })
  commands.send({ type: 'mark-read', roomId: 'r1' })
  clock += MAX_WAIT - 1
  commands.send({ type: 'open-room', roomId: 'r2' })
  clock += 2
  commands.onReady(at.win.contents)
  t.alike(types(at.win), ['open-room'], 'only the one still fresh')
})
