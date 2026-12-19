// "Open this link?": a click on a message's link opens nothing until the person says so; the dialog
// shows the host over the whole address with Cancel focused, "Don't ask again" turns asking off on
// this device (Settings → Privacy & security turns it back on), and a lookalike's address asks
// every time, with no such box. The whole renderer, booted on the fake DOM (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'e'.repeat(64)
const LINK = 'https://www.youtube.com/watch?v=capy'
const LOOKALIKE = 'https://аpple.com/'

test('should ask before a link opens, until told not to', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const opened = []
  window.bridge.openLink = (href) => {
    opened.push(href)
    return Promise.resolve(true)
  }
  const settings = await app.load('js/settings.js')
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2 }
    ]
  })
  const now = Date.now()
  app.frame({
    type: 'messages',
    roomId: ROOM,
    messages: [
      { id: now + '-1', at: now, from: BO, mine: false, text: 'Look ' + LINK },
      { id: now + '-2', at: now + 1, from: BO, mine: false, text: 'And ' + LOOKALIKE }
    ]
  })
  await app.settle(30)
  const links = [...document.querySelectorAll('#pane-chat .msg-link')]
  t.alike(
    links.map((link) => link.dataset.link),
    [LINK, 'https://xn--pple-43d.com/'],
    'both are links, the lookalike as the browser asks for it'
  )
  const dialog = () => document.querySelector('.modal-dialog.link-ask')
  const click = (link) => link.dispatchEvent(new window.MouseEvent('click', { button: 0 }))
  const press = (text) =>
    [...dialog().querySelectorAll('button')].find((button) => button.textContent === text).click()

  click(links[0])
  await app.settle(20)
  t.ok(dialog(), 'a click asks first')
  t.is(opened.length, 0, 'and opens nothing')
  t.is(dialog().querySelector('.link-ask__host').textContent, 'www.youtube.com')
  t.is(dialog().querySelector('.link-ask__url').textContent, LINK)
  t.is(dialog().querySelector('.link-ask__address').getAttribute('dir'), 'ltr')
  t.is(
    document.activeElement?.textContent,
    'Cancel',
    'Cancel has the focus: Enter on it opens nothing'
  )
  press('Cancel')
  await app.settle(20)
  t.absent(dialog(), 'Cancel closes it')
  t.is(opened.length, 0, 'and nothing opened')

  click(links[0])
  await app.settle(20)
  press('Open')
  await app.settle(20)
  t.alike(opened, [LINK], 'Open opens exactly that link')
  t.is(settings.get('askBeforeLinks'), true, 'and asks again next time')

  click(links[0])
  await app.settle(20)
  document.getElementById('link-ask-again').checked = true
  press('Open')
  await app.settle(20)
  t.is(settings.get('askBeforeLinks'), false, 'Don’t ask again turns asking off')
  click(links[0])
  await app.settle(20)
  t.absent(dialog(), 'the next link opens at once')
  t.is(opened.length, 3)

  click(links[1])
  await app.settle(20)
  t.ok(dialog(), 'a lookalike asks even so')
  t.is(dialog().querySelector('.link-ask__host').textContent, 'xn--pple-43d.com', 'its real host')
  t.ok(dialog().querySelector('.link-ask__warning').textContent.includes('аpple.com'))
  t.absent(document.getElementById('link-ask-again'), 'with no Don’t ask again')
  press('Cancel')
  await app.settle(20)
  t.is(opened.length, 3)

  settings.set('askBeforeLinks', true) // Settings → Privacy & security
  click(links[0])
  await app.settle(20)
  t.ok(dialog(), 'asked again once the setting is back on')
  press('Cancel')
})
