const test = require('brittle')
const fs = require('fs')
const path = require('path')
const rules = require('capy-worker/lib/rules')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'note-model.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [
  'between',
  'spread',
  'lines',
  'placeAfter',
  'afterIndex',
  'covers',
  'shortcut',
  'mentionAt',
  'peopleFor',
  'ownerKept',
  'takeDraft',
  'holder',
  'yields',
  'lostEdit',
  'seenBySomeone',
  'plainText',
  'templateFor',
  'templates',
  'startOps',
  'appendOps',
  'MAX_OPS',
  'MAX_RECORDS',
  'MAX_BLOCKS',
  'newId',
  'KINDS',
  'LOCK_FOR'
]
const random = {
  getRandomValues(bytes) {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
    return bytes
  }
}
// eslint-disable-next-line no-new-func
const m = new Function('crypto', SOURCE + `\nreturn { ${NAMES.join(', ')} }`)(random)

test('should find the same places as the worker, so a document sorts the same on both sides', (t) => {
  for (const [a, b] of [
    [null, null],
    [null, 'a'],
    ['a', null],
    ['a', 'b'],
    ['a', 'a1'],
    ['zz', null],
    ['', '0'],
    ['a', 'ab']
  ]) {
    t.is(m.between(a, b), rules.noteBetween(a, b), `${a} ${b}`)
  }
  t.alike(m.spread(5), rules.noteSpread(5))
  t.is(m.KINDS.join(), rules.NOTE_KINDS.join(), 'the same kinds of block')
})

test('should list the lines of a document by place, then id, and place one after another', (t) => {
  const blocks = [
    { id: 'c', pos: 'm', deleted: false },
    { id: 'a', pos: 'g', deleted: false },
    { id: 'gone', pos: 'h', deleted: true },
    { id: 'b', pos: 'g', deleted: false }
  ]
  const list = m.lines(blocks)
  t.alike(
    list.map((block) => block.id),
    ['a', 'b', 'c']
  )
  t.is(m.placeAfter(list, null) < 'g', true, 'first')
  t.is(m.placeAfter(list, list[0]), null, 'two lines at one place leave no room between them')
  t.is(m.afterIndex(list, list[0]), 1)
  t.is(m.afterIndex(list, null), 0)
  t.ok(m.placeAfter(list, list[1]) > 'g' && m.placeAfter(list, list[1]) < 'm', 'between b and c')
  t.ok(m.placeAfter(list, list[2]) > 'm', 'last')
  const removed = m.placeAfter(list, blocks[2])
  t.ok(removed > 'g' && removed < 'm', 'after a block that was removed since: ' + removed)
  t.ok(m.covers({ text: 'a', kind: 'text', x: 1 }, { text: 'a', kind: 'text' }))
  t.absent(m.covers({ text: 'a' }, { text: 'b' }))
})

test('should read what is typed: shortcuts, mentions and who owns a line', (t) => {
  t.alike(m.shortcut('# Goals'), { kind: 'heading', text: 'Goals' })
  t.alike(m.shortcut('- one'), { kind: 'bullet', text: 'one' })
  t.alike(m.shortcut('* '), { kind: 'bullet', text: '' })
  t.alike(m.shortcut('[] send'), { kind: 'check', text: 'send' })
  t.alike(m.shortcut('[ ] send'), { kind: 'check', text: 'send' })
  t.is(m.shortcut('plain'), null)
  t.is(m.shortcut('#nope'), null)

  t.alike(m.mentionAt('call @an', 8), { start: 5, query: 'an' })
  t.alike(m.mentionAt('@', 1), { start: 0, query: '' })
  t.is(m.mentionAt('mail@x', 6), null, 'an @ in the middle of a word is no mention')
  t.is(m.mentionAt('call @ana and', 13), null, 'the caret has moved on')

  const people = [
    { key: 'k2', name: 'Bruno', tag: 'b2' },
    { key: 'k1', name: 'Ana', tag: 'a1' },
    { key: 'k3', name: 'Joana', tag: 'c3' },
    { key: 'k4', name: null, tag: 'ana4' }
  ]
  t.alike(
    m.peopleFor(people, 'an').map((person) => person.key),
    ['k1', 'k4', 'k3'],
    'those that start with it first (the tag counts too), then the rest'
  )
  t.is(m.peopleFor(people, '').length, 4)
  t.is(m.ownerKept('Send it @Ana now', 'k1', people), 'k1')
  t.is(m.ownerKept('Send it', 'k1', people), '', 'the name left the words: so did the owner')
  t.is(m.ownerKept('Send it @x', 'nobody', people), '')
  t.is(m.ownerKept('Send it @Ana', '', people), '')
})

test('should lock a block to whoever types in it, the smaller key first, for a while', (t) => {
  const drafts = new Map()
  m.takeDraft(drafts, 'bb', { id: 'b1', text: 'hel' }, 1000)
  t.alike(m.holder(drafts, 'b1', 2000), { from: 'bb', text: 'hel' })
  t.is(m.holder(drafts, 'b2', 2000), null, 'another block is free')
  t.is(m.holder(drafts, 'b1', 1000 + m.LOCK_FOR), null, 'the lock ends a while after the last word')
  m.takeDraft(drafts, 'aa', { id: 'b1', text: 'hello' }, 1500)
  t.is(m.holder(drafts, 'b1', 2000).from, 'aa', 'two at once: the smaller key holds it')
  m.takeDraft(drafts, 'aa', null, 1600)
  t.is(m.holder(drafts, 'b1', 2000).from, 'bb', 'it frees when they leave the block')
  t.ok(m.yields('bb', 'aa'), 'the bigger key gives it up')
  t.absent(m.yields('aa', 'bb'))
})

test('should tell a write that crossed another from one that followed it', (t) => {
  const me = 'me'
  const unseen = { text: 'mine', base: 10, at: null }
  t.ok(
    m.lostEdit(unseen, { by: 'her', text: 'hers', at: 30, base: 10 }, me),
    'from the same version'
  )
  t.ok(m.lostEdit(unseen, { by: 'her', text: 'hers', at: 30, base: 5 }, me), 'from an older one')
  t.absent(m.lostEdit(unseen, { by: 'her', text: 'hers', at: 30, base: 20 }, me), 'she saw mine')
  t.absent(m.lostEdit(unseen, { by: 'me', text: 'x', at: 30, base: 10 }, me), 'mine is not lost')
  t.absent(m.lostEdit(unseen, { by: 'her', text: 'mine', at: 30, base: 10 }, me), 'the same words')
  t.absent(m.lostEdit(null, { by: 'her', text: 'x', at: 1, base: 0 }, me), 'nothing written')
  const landed = { text: 'mine', base: 10, at: 20 }
  t.ok(m.lostEdit(landed, { by: 'her', text: 'hers', at: 30, base: 15 }, me), 'she did not see 20')
  t.absent(m.lostEdit(landed, { by: 'her', text: 'hers', at: 30, base: 20 }, me), 'she saw it')
  t.absent(m.lostEdit(landed, { by: 'her', text: 'hers', at: 15, base: 5 }, me), 'older than mine')
  t.ok(
    m.lostEdit(landed, { by: 'her', text: 'hers', at: 20, base: 10 }, me),
    'at the same moment as mine, by a bigger key'
  )

  t.ok(m.seenBySomeone(unseen, { by: 'her', base: 20 }, me))
  t.absent(m.seenBySomeone(unseen, { by: 'her', base: 10 }, me))
  t.ok(m.seenBySomeone(landed, { by: 'her', base: 20 }, me))
  t.absent(m.seenBySomeone(landed, { by: 'her', base: 19 }, me))
  t.absent(m.seenBySomeone(landed, { by: 'me', base: 99 }, me))
  t.absent(m.seenBySomeone(null, { by: 'her', base: 99 }, me))
})

test('should start a document from a template, the same on every device, and say it as text', (t) => {
  const say = (text) => text.split('|')[0]
  const all = m.templates(say)
  t.alike(Object.keys(all), ['daily', 'one-on-one', 'planning', 'interview', 'retro'])
  t.is(all.daily.label, 'Daily')
  for (const template of Object.values(all)) {
    const ops = m.startOps(template.blocks)
    t.ok(ops.length <= rules.MAX_NOTE_OPS, template.label + ' fits one save')
    t.ok(rules.noteOpsOf(ops).length === ops.length, template.label + ' passes the worker')
    t.alike(
      ops.map((op) => op.id),
      ops.map((_, i) => 'tpl-' + i),
      'the same ids'
    )
  }
  t.alike(m.templateFor('standup'), 'daily')
  t.is(m.templateFor('one-on-one'), 'one-on-one')
  t.is(m.templateFor('interview'), 'interview')
  t.is(m.templateFor('meeting'), null)

  const ops = m.startOps(all.daily.blocks)
  const text = m.plainText(
    ops.map((op, i) => ({ ...op, text: op.kind === 'bullet' ? 'item ' + i : op.text })),
    () => 'Ana'
  )
  t.is(text.split('\n')[0], '# Yesterday')
  t.is(text.split('\n')[1], '- item 1')
  const checks = m.plainText(
    [
      { id: 'a', pos: 'a', kind: 'check', text: 'Send it', done: true, owner: 'k1' },
      { id: 'b', pos: 'b', kind: 'check', text: 'Call @Ana', done: false, owner: 'k1' },
      { id: 'c', pos: 'c', kind: 'text', text: 'Plain', done: false }
    ],
    () => 'Ana'
  )
  t.is(checks, '[x] Send it (Ana)\n[ ] Call @Ana\nPlain')

  const one = m.newId()
  t.ok(/^[A-Za-z0-9_-]{1,40}$/.test(one), 'a block id')
  t.not(one, m.newId())
})

test('should add blocks at the end of a document, after every place it has, as the worker takes them', (t) => {
  const doc = [
    { id: 'a', pos: 'i', deleted: false },
    { id: 'b', pos: 'k', deleted: true },
    { id: 'c', pos: 'j', deleted: false }
  ]
  const ops = m.appendOps(doc, [
    { kind: 'heading', text: 'Notes by Ana' },
    { kind: 'bullet', text: 'pricing' }
  ])
  t.is(ops.length, 2)
  t.ok(
    ops.every((op) => op.pos > 'k'),
    'after the last place'
  )
  t.ok(ops[0].pos < ops[1].pos, 'in the order given')
  t.is(new Set(ops.map((op) => op.id)).size, 2, 'an id each')
  t.alike(
    m.lines([...doc, ...ops]).map((block) => block.text ?? block.id),
    ['a', 'c', 'Notes by Ana', 'pricing']
  )
  t.ok(rules.noteOpsOf(ops).length === 2, 'the worker takes them')
  t.is(m.MAX_OPS, rules.MAX_NOTE_OPS, 'a save holds what the worker takes')

  const empty = m.appendOps([], [{ kind: 'text', text: 'first' }], () => 'b1')
  t.alike(empty, [
    {
      id: 'b1',
      kind: 'text',
      text: 'first',
      done: false,
      owner: '',
      task: '',
      pos: m.between(null, null),
      deleted: false,
      base: 0
    }
  ])
  const many = Array.from({ length: m.MAX_BLOCKS }, () => ({ kind: 'text', text: 'x' }))
  const all = m.appendOps([], many)
  t.is(all.length, m.MAX_BLOCKS)
  t.ok(
    all.every((op, i) => i === 0 || all[i - 1].pos < op.pos),
    'places keep sorting'
  )
  t.ok(rules.noteOpsOf(all.slice(0, m.MAX_OPS)).length === m.MAX_OPS)
  t.is(m.appendOps(doc, many), null, 'a full document takes no more')
  t.is(m.MAX_RECORDS, rules.MAX_NOTE_RECORDS)
  const removed = Array.from({ length: m.MAX_RECORDS - 1 }, (_, i) => ({
    id: 'r' + i,
    pos: 'a',
    deleted: true
  }))
  t.is(m.appendOps(removed, many.slice(0, 2)), null, 'nor one that keeps too many blocks')
  t.is(m.appendOps(removed, many.slice(0, 1)).length, 1)
  const last = [{ id: 'z', pos: 'z'.repeat(24), deleted: false }]
  t.is(m.appendOps(last, many.slice(0, 1)), null, 'no place after the last: nothing to add')
})
