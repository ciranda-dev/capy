const test = require('brittle')
const fs = require('fs')
const path = require('path')

const source = fs.readFileSync(path.join(__dirname, '../renderer/js/groups.js'), 'utf8')
const safe = fs.readFileSync(path.join(__dirname, '../renderer/js/safe.js'), 'utf8')
// eslint-disable-next-line no-new-func
const { textOf } = new Function(safe.replace(/^export /gm, '') + '\nreturn { textOf }')()

function load() {
  const values = {}
  const settings = { get: (key) => values[key], set: (key, value) => (values[key] = value) }
  const body = source.replace(/^import[\s\S]*?from\s+'[^']+'\s*$/gm, '').replace(/^export /gm, '')
  // eslint-disable-next-line no-new-func
  return new Function(
    'settings',
    'attempt',
    'textOf',
    body +
      '\nreturn { setGroups, onGroups, sections, groupOf, hasGroups, isCollapsed, setCollapsed, noteRooms, listedIds, onRoomIds, isPlaced, sharedOf, orgOf, PERSONAL }'
  )(settings, (fn) => fn(), textOf)
}

const room = (id) => ({ id })

test('without groups the room list stays one list', (t) => {
  const groups = load()
  t.is(groups.sections([room('a')]), null)
  t.absent(groups.hasGroups())
})

test('personal rooms first, then each organization with its own, in the order given', (t) => {
  const groups = load()
  groups.setGroups(
    [
      { id: 'acme', name: 'Acme', rooms: new Set(['b', 'd']) },
      { id: 'beta', name: 'Beta', rooms: new Set() }
    ],
    new Set(['a', 'b', 'c', 'd'])
  )
  const parts = groups.sections(['a', 'b', 'c', 'd', 'e'].map(room))
  t.alike(
    parts.map((part) => [part.id, part.rooms.map((r) => r.id)]),
    [
      [null, ['e']],
      [groups.PERSONAL, ['a', 'c']],
      ['acme', ['b', 'd']],
      ['beta', []]
    ]
  )
  t.is(groups.groupOf('d').name, 'Acme')
  t.is(groups.groupOf('a'), null)
  t.ok(groups.isPlaced('a'))
  t.absent(groups.isPlaced('e'), 'a room not looked up yet is not called personal')
})

test('the same groups again redraw nothing', (t) => {
  const groups = load()
  let drawn = 0
  groups.onGroups(() => drawn++)
  groups.setGroups([{ id: 'acme', name: 'Acme', rooms: new Set(['b', 'a']) }], new Set(['a', 'b']))
  groups.setGroups([{ id: 'acme', name: 'Acme', rooms: new Set(['a', 'b']) }], new Set(['b', 'a']))
  t.is(drawn, 1)
})

test('a shared room names its host, its guests and the organization of each person', (t) => {
  const groups = load()
  let drawn = 0
  groups.onGroups(() => drawn++)
  const acme = [{ id: 'acme', name: 'Acme', rooms: new Set(['a', 'b']) }]
  const shared = { host: 'Acme', guests: ['Beta'], people: { ana: 'Acme', bruno: 'Beta' } }
  groups.setGroups(acme, new Set(['a', 'b']), new Map([['a', shared]]))
  t.alike(groups.sharedOf('a'), shared)
  t.is(groups.sharedOf('b'), null, 'a room not shared stays as it was')
  t.is(groups.orgOf('a', 'bruno'), 'Beta')
  t.is(groups.orgOf('a', 'carla'), '', 'someone in neither organization has none')
  t.is(groups.orgOf('b', 'ana'), '')
  groups.setGroups(acme, new Set(['a', 'b']), new Map([['a', { ...shared }]]))
  t.is(drawn, 1)
  groups.setGroups(
    acme,
    new Set(['a', 'b']),
    new Map([['a', { ...shared, guests: ['Beta', 'Gama'] }]])
  )
  t.is(drawn, 2, 'a new guest redraws')
  groups.setGroups(
    acme,
    new Set(['a', 'b']),
    new Map([['a', { ...shared, guests: ['Beta', 'Gama'], people: { bruno: 'Gama' } }]])
  )
  t.is(drawn, 3, 'a change of people alone redraws')
  t.is(groups.orgOf('a', 'bruno'), 'Gama')
  groups.setGroups(acme, new Set(['a', 'b']))
  t.is(groups.sharedOf('a'), null)
  t.is(drawn, 4)
})

test('an organization beside a name is text, and never a long one', (t) => {
  const groups = load()
  const people = { ana: 'A'.repeat(300), cy: { name: 'Acme' } }
  groups.setGroups([], new Set(['a']), new Map([['a', { host: 'Acme', guests: ['Beta'], people }]]))
  t.is(groups.orgOf('a', 'ana'), 'A'.repeat(100) + '…')
  t.is(groups.orgOf('a', 'cy'), '')
  t.is(groups.orgOf('a', 'constructor'), '', 'nothing from the prototype')
})

test('a section folds and unfolds on its own', (t) => {
  const groups = load()
  groups.setCollapsed('acme', true)
  groups.setCollapsed(groups.PERSONAL, true)
  groups.setCollapsed(groups.PERSONAL, false)
  t.ok(groups.isCollapsed('acme'))
  t.absent(groups.isCollapsed(groups.PERSONAL))
})

test('the extension hears of the room list only when its rooms change', (t) => {
  const groups = load()
  let heard = 0
  groups.onRoomIds(() => heard++)
  groups.noteRooms([room('a'), room('b')])
  groups.noteRooms([room('b'), room('a')])
  groups.noteRooms([room('a')])
  t.is(heard, 2)
  t.alike(groups.listedIds(), ['a'])
})
