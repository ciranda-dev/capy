const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const CY = 'c'.repeat(64)
const ROOM = '7'.repeat(64)
const NOW = Date.now()

test('a shared room names both organizations and each person’s', { skip: isBare }, async (t) => {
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
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({
    type: 'rooms',
    rooms: [{ id: ROOM, name: 'design', invite: 'i'.repeat(106), info: { at: 2 } }]
  })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, online: true },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: true },
      { key: CY, name: 'Cy', tag: 'cccc', look: 3, online: true }
    ]
  })
  app.frame({
    type: 'messages',
    roomId: ROOM,
    messages: [
      { id: '001760000000001-0a0b0c0d', from: BO, at: NOW - 2000, text: 'From Beta', sealed: true },
      {
        id: '001760000000002-0a0b0c0d',
        from: CY,
        at: NOW - 1000,
        text: 'From nowhere',
        sealed: true
      }
    ]
  })
  await app.settle(40)
  const q = (selector) => document.querySelector(selector)
  const all = (selector) => [...document.querySelectorAll(selector)]
  const membersButton = all('#pane-chat .chat-header__actions button').find(
    (button) => button.getAttribute('aria-label') === 'Members'
  )
  membersButton.click()
  await app.settle(20)

  const groups = await app.load('js/groups.js')
  const share = (shared) => {
    const map = shared ? new Map([[ROOM, shared]]) : undefined
    groups.setGroups([{ id: 'acme', name: 'Acme', rooms: new Set([ROOM]) }], new Set([ROOM]), map)
  }
  const orgOfRow = (name) =>
    all('#pane-chat .member')
      .find((row) => row.querySelector('.member__name')?.textContent.startsWith(name))
      ?.querySelector('.member__org')?.textContent ?? null
  const orgOfAuthor = (name) =>
    all('#pane-chat .group__name')
      .find((line) => line.textContent.startsWith(name))
      ?.querySelector('.group__org')?.textContent ?? null
  const tag = () => q('#pane-chat .chat-header__meta .org-tag')

  share({ host: 'Acme', guests: ['Beta Studio'], people: { [ME]: 'Acme', [BO]: 'Beta Studio' } })
  await app.settle(20)
  t.is(tag().className, 'org-tag org-tag--shared')
  t.is(
    tag().querySelector('.org-tag__name').textContent,
    'Room of \u2068Acme\u2069, shared with \u2068Beta Studio\u2069',
    'each name keeps its own direction'
  )
  t.alike(
    all('#pane-chat .chat-header__meta .org-tag__mark').map((mark) => mark.textContent),
    ['A', 'B'],
    'both marks'
  )
  t.is(orgOfRow('Ana'), 'Acme')
  t.is(orgOfRow('Bo'), 'Beta Studio')
  t.is(orgOfRow('Cy'), null, 'someone in neither organization has none')
  t.is(orgOfAuthor('Bo'), 'Beta Studio')
  t.is(orgOfAuthor('Cy'), null)

  share({ host: 'Acme', guests: ['Beta Studio'], people: { [ME]: 'Acme', [BO]: 'Gama' } })
  await app.settle(20)
  t.is(orgOfRow('Bo'), 'Gama', 'a change of people alone redraws the members')
  t.is(orgOfAuthor('Bo'), 'Gama', 'and the messages')

  share({ host: '', guests: [''], people: {} })
  await app.settle(20)
  t.is(tag().className, 'org-tag', 'a share with no names falls back to the room’s organization')
  t.is(tag().querySelector('.org-tag__name').textContent, 'Room of Acme')

  share(null)
  await app.settle(20)
  t.is(tag().querySelector('.org-tag__name').textContent, 'Room of Acme')
  t.is(all('#pane-chat .member__org').length + all('#pane-chat .group__org').length, 0)
  t.alike(app.uncaught, [])
})
