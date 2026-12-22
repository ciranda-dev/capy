const test = require('brittle')
const fs = require('fs')
const path = require('path')

const source = fs.readFileSync(
  path.join(__dirname, '..', 'renderer', 'js', 'contact-sections.js'),
  'utf8'
)
// eslint-disable-next-line no-new-func
const sections = new Function(
  source.replace(/^export /gm, '') +
    '\nreturn { shownName, peopleSections, canAddTo, addableTo, roomsFor }'
)()

const ROOM = 'e'.repeat(64)
const OTHER = 'f'.repeat(64)
const ME = '9'.repeat(64)
const IN_ROOM = [{ id: ROOM, name: 'Room' }]
const person = (key, fields = {}) => ({
  key: key.repeat(64),
  tag: key.repeat(4),
  name: '',
  nickname: '',
  blocked: false,
  state: null,
  online: false,
  rooms: [],
  orgs: [],
  adding: [],
  ...fields
})
const room = (id, fields = {}) => ({
  id,
  name: id,
  secure: null,
  banned: false,
  direct: null,
  members: new Map([[ME, { me: true }]]),
  ...fields
})

test('a nickname is shown before the name', (t) => {
  t.is(sections.shownName(person('a', { name: 'Mei Tanaka', nickname: 'Mei' })), 'Mei')
  t.is(sections.shownName(person('a', { name: 'Mei Tanaka' })), 'Mei Tanaka')
})

test('mutual contacts, sent requests, then the people of your rooms, blocked apart', (t) => {
  const list = [
    person('a', { name: 'Ana', state: 'mutual' }),
    person('b', { name: 'Bo', rooms: IN_ROOM }),
    person('c', { name: 'Cy', state: 'mutual', rooms: IN_ROOM }),
    person('d', { name: 'No room' }),
    person('e', { name: 'Gone', state: 'mutual', blocked: true }),
    person('f', { name: 'Hidden', rooms: IN_ROOM, blocked: true }),
    person('1', { name: 'Org', orgs: ['Ciranda'] }),
    person('2', { name: 'Sent', state: 'sent', rooms: IN_ROOM }),
    person('3', { name: 'Asks', state: 'asked', rooms: IN_ROOM })
  ]
  const names = (part) => part.map((contact) => contact.name)
  const all = sections.peopleSections(list)
  t.alike(names(all.contacts), ['Ana', 'Cy'])
  t.alike(names(all.sent), ['Sent'], 'a request sent waits apart')
  t.alike(names(all.blocked), ['Gone', 'Hidden'], 'blocked people apart, to unblock')
  t.alike(
    names(all.people),
    ['Bo', 'Org'],
    'someone who asked is in Requests, and someone you share nothing with is not listed'
  )
})

test('online first, then by the name shown, and the search reads nicknames, names and tags', (t) => {
  const list = [
    person('a', { name: 'Zoe', state: 'mutual' }),
    person('b', { name: 'Ana', state: 'mutual' }),
    person('c', { name: 'Mo', state: 'mutual', online: true }),
    person('d', { name: 'Yan', nickname: 'Boss', state: 'mutual' })
  ]
  const shown = (query) =>
    sections.peopleSections(list, query).contacts.map((contact) => sections.shownName(contact))
  t.alike(shown(), ['Mo', 'Ana', 'Boss', 'Zoe'])
  t.alike(shown(' an '), ['Ana', 'Boss'], 'Yan matches by name under the nickname')
  t.alike(shown('BOSS'), ['Boss'])
  t.alike(
    sections.peopleSections(list, 'ddd').contacts.map((contact) => contact.tag),
    ['dddd']
  )
  t.alike(shown('nobody'), [])
})

test('mutual contacts not in the room can be added, to a secure room only by its owner', (t) => {
  const { addableTo } = sections
  const list = [
    person('a', { state: 'mutual' }),
    person('b', { state: 'mutual' }),
    person('c', { state: 'mutual', adding: [ROOM] }),
    person('d', { rooms: IN_ROOM }),
    person('e', { state: 'mutual', blocked: true }),
    person('f', { orgs: ['Ciranda'] }),
    person('g', { state: 'sent' }),
    person('h', { state: 'asked' })
  ]
  const here = room(ROOM, {
    members: new Map([
      [ME, { me: true }],
      ['b'.repeat(64), {}]
    ])
  })
  const tags = (out) => out.map((contact) => contact.tag)
  t.alike(tags(addableTo(list, here)), ['aaaa', 'ffff'], 'and the organization’s people')
  t.alike(
    tags(addableTo(list, { ...here, direct: { key: 'x' } })),
    ['aaaa', 'ffff'],
    'a direct room too'
  )
  t.alike(addableTo(list, { ...here, secure: { capacity: 4 } }), [], 'not a secure room of another')
  const owned = new Map([[ME, { me: true, role: 'owner' }]])
  t.alike(tags(addableTo(list, { ...here, secure: { capacity: 4 }, members: owned })), [
    'aaaa',
    'bbbb',
    'ffff'
  ])
  t.alike(addableTo(list, { ...here, banned: true }), [], 'nor one that removed you')
  t.alike(addableTo(list, { ...here, name: null }), [], 'nor one still opening')
  t.alike(addableTo(list, { ...here, waiting: true }), [], 'nor one this device is not let in yet')
  const left = new Map([
    [ME, { me: true }],
    ['b'.repeat(64), { left: true }]
  ])
  t.alike(
    tags(addableTo(list, { ...here, members: left })),
    ['aaaa', 'bbbb', 'ffff'],
    'who left can come back'
  )
  t.alike(addableTo(list, null), [])
  t.alike(tags(addableTo(list, here, ' AAA ')), ['aaaa'], 'searched by tag')
  t.alike(addableTo(list, here, 'nobody'), [])
})

test('a contact is offered the rooms they are not in yet, no direct room among them', (t) => {
  const rooms = [
    room(ROOM),
    room(OTHER),
    room('secure', { secure: { capacity: 4 } }),
    room('banned', { banned: true }),
    room('direct', { dm: true, direct: { key: 'x', name: 'X' } }),
    room('asked', { dm: true }),
    room('adding'),
    room('opening', { name: null }),
    room('owned', {
      secure: { capacity: 4 },
      members: new Map([
        [ME, { me: true, owner: true }],
        ['a'.repeat(64), {}]
      ])
    })
  ]
  const contact = person('a', { state: 'mutual', rooms: IN_ROOM, adding: ['adding'] })
  t.alike(
    sections.roomsFor(contact, rooms).map((one) => one.id),
    [OTHER]
  )
})
