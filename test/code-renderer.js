const test = require('brittle')
const fs = require('fs')
const path = require('path')

// Code in messages (renderer/js/code.js): an ES module with no imports, read and evaluated here as
// test/links-renderer.js does. How the window reads a message's code, and the composer's edits
// (wrapping a selection, Tab and Enter in a block, what a paste offers)
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'code.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const NAMES = [
  'LANG',
  'codeParts',
  'codeRanges',
  'inCode',
  'plainText',
  'lineParts',
  'blocksOf',
  'draftLines',
  'hasBlock',
  'blockAt',
  'inCodeAt',
  'wrapCode',
  'toggleCode',
  'indentLines',
  'newLine',
  'leaveBlock',
  'looksLikeCode'
]
// eslint-disable-next-line no-new-func
const c = new Function(SOURCE + '\nreturn { ' + NAMES.join(', ') + ' }')()

// The parts as [type, text] (and the language of a block)
const shapes = (text) =>
  c
    .codeParts(text)
    .map((part) =>
      part.type === 'block' ? [part.type, part.text, part.lang] : [part.type, part.text]
    )

// An edit applied: the value after it and what it selects
const apply = (value, edit) => {
  const next = value.slice(0, edit.from) + edit.text + value.slice(edit.to)
  return { value: next, selected: next.slice(edit.start, edit.end) }
}

test('inline code between one or two backticks, on one line', (t) => {
  t.alike(shapes('run `npm test` now'), [
    ['text', 'run '],
    ['code', 'npm test'],
    ['text', ' now']
  ])
  t.alike(shapes('`a` and `b`'), [
    ['code', 'a'],
    ['text', ' and '],
    ['code', 'b']
  ])
  t.alike(shapes('``a ` b``'), [['code', 'a ` b']], 'two backticks hold one')
  t.alike(shapes('`` `x` ``'), [['code', '`x`']], 'a space at both ends goes')
  t.alike(shapes('` x`'), [['code', ' x']], 'a space at one end stays')
  t.alike(shapes('`  keep   spaces  `'), [['code', ' keep   spaces ']], 'every other space stays')
  t.alike(shapes('`\ttab`'), [['code', '\ttab']])
  t.alike(shapes('`a\nb`'), [['text', '`a\nb`']], 'not over a line break')
  t.alike(shapes('` `'), [['text', '` `']], 'only spaces is no code')
  t.alike(shapes('``'), [['text', '``']])
  t.alike(shapes('it`s here'), [['text', 'it`s here']], 'a lone backtick is text')
  t.alike(shapes('`a``'), [['text', '`a``']], 'a run closes only a run of its size')
  t.alike(
    shapes('`a\n`b`'),
    [
      ['text', '`a\n'],
      ['code', 'b']
    ],
    'the next line has its own'
  )
})

test('blocks between three backticks or more, their language, every space', (t) => {
  const python = 'def f(x):\n    if x:\n\treturn 1\n'
  t.alike(shapes('```python\n' + python + '```'), [['block', python.slice(0, -1), 'python']])
  t.alike(shapes('```\n  indented\n```'), [['block', '  indented', '']], 'no language')
  t.alike(shapes('```x = 1```'), [['block', 'x = 1', '']], 'on one line, no language')
  t.alike(shapes('```js code```'), [['block', 'js code', '']], 'a word with no line break is code')
  t.alike(shapes('```return\n```'), [['block', 'return', '']], 'a word alone is the code')
  for (const lang of ['c++', 'objective-c', 'shell-session', 'c#', 'node.js', 'x_1']) {
    t.alike(shapes('```' + lang + '\nok\n```'), [['block', 'ok', lang]], lang)
  }
  t.alike(shapes('```  ts  \nok\n```'), [['block', 'ok', 'ts']], 'the language line is trimmed')
  t.alike(
    shapes('```two words\nok\n```'),
    [['block', 'two words\nok', '']],
    'two words are code, not a language'
  )
  t.alike(shapes('```\ncode\n   ```'), [['block', 'code', '']], 'the closing line is not code')
  t.alike(shapes('```\n\n  a\n\n```'), [['block', '\n  a\n', '']], 'blank lines inside stay')
  t.alike(
    shapes('see:\n```\na\n```\nthen'),
    [
      ['text', 'see:\n'],
      ['block', 'a', ''],
      ['text', '\nthen']
    ],
    'with text around'
  )
  t.alike(shapes('````\n```js\nx\n```\n````'), [['block', '```js\nx\n```', '']], 'four hold three')
  t.alike(shapes('```\nlet s = `x` + ``y``\n```'), [['block', 'let s = `x` + ``y``', '']])
  t.alike(shapes('`a ``` b`'), [['code', 'a ``` b']], 'inline code holds a fence')
  t.alike(shapes('```\n```'), [['text', '```\n```']], 'nothing in it is no block')
  t.alike(shapes('```\n   \n```'), [['text', '```\n   \n```']], 'only spaces either')
  t.alike(
    shapes('```\na\n````'),
    [['block', 'a\n````', '']],
    'a longer run doesn’t close a shorter one: it runs to the end'
  )
})

test('a fence that never closes runs to the end, when it opens its line', (t) => {
  t.alike(shapes('```\nnever closed'), [['block', 'never closed', '']])
  t.alike(shapes('```js\nconst a = 1\n'), [['block', 'const a = 1', 'js']], 'its language')
  t.alike(
    shapes('look:\n  ```\nx'),
    [
      ['text', 'look:\n  '],
      ['block', 'x', '']
    ],
    'after spaces on its line, and text before'
  )
  t.alike(
    shapes('```\nopen `and` on'),
    [['block', 'open `and` on', '']],
    'what follows is all code, inline code too'
  )
  t.alike(shapes('```'), [['text', '```']], 'a fence alone is not one yet')
  t.alike(shapes('```js'), [['text', '```js']], 'nor a fence and its language')
  t.alike(shapes('```js\n  \n'), [['text', '```js\n  \n']], 'nor one with only spaces after')
  t.alike(shapes('say ```\nx'), [['text', 'say ```\nx']], 'mid-line, it opens nothing')
  t.alike(shapes('```two words\nx'), [['text', '```two words\nx']], 'two words are no language')
  t.alike(
    shapes('```\n```\nfoo'),
    [['text', '```\n```\nfoo']],
    'the fence that closed an empty pair opens nothing'
  )
  t.alike(
    shapes('```\na\n```\nb\n```\nc'),
    [
      ['block', 'a', ''],
      ['text', '\nb\n'],
      ['block', 'c', '']
    ],
    'after a closed block'
  )
})

test('where the parts are, and nothing else', (t) => {
  t.alike(c.codeParts(''), [])
  t.alike(c.codeParts(null), [])
  t.alike(c.codeParts(42), [])
  t.alike(c.codeParts('plain'), [{ type: 'text', start: 0, end: 5, text: 'plain' }])
  const text = 'a `b` c\n```js\nd\n```'
  const parts = c.codeParts(text)
  t.alike(
    parts.map(({ type, start, end }) => [type, start, end]),
    [
      ['text', 0, 2],
      ['code', 2, 5],
      ['text', 5, 8],
      ['block', 8, 19]
    ]
  )
  t.is(parts.map((part) => text.slice(part.start, part.end)).join(''), text, 'they make the text')
  t.alike(c.codeRanges(text), [
    [2, 5],
    [8, 19]
  ])
  t.alike(c.codeRanges('no code'), [])
  t.ok(c.inCode([[2, 5]], 3, 4))
  t.ok(c.inCode([[2, 5]], 0, 3), 'touching is in')
  t.absent(c.inCode([[2, 5]], 5, 9), 'right after is out')
  t.absent(c.inCode([], 0, 9))
})

test('a long message is read in one pass', (t) => {
  const many = '`a` '.repeat(1000)
  t.is(c.codeParts(many).filter((part) => part.type === 'code').length, 1000)
  const stray = '`\n'.repeat(2000)
  t.is(c.codeParts(stray).length, 1, 'stray backticks are one text')
  const mixed = Array.from({ length: 60 }, (_, i) => '`'.repeat(i + 1) + 'x').join('\n')
  const started = Date.now()
  c.codeParts(mixed.repeat(2))
  t.ok(Date.now() - started < 200, 'runs of every size, quickly')
})

test('plain text for where nothing is drawn', (t) => {
  t.is(c.plainText('run `npm test` now'), 'run npm test now')
  t.is(c.plainText('look:\n```js\nconst a = 1\n```'), 'look:\nconst a = 1')
  t.is(
    c.plainText('`a` :capy-hi:', (text) => text.toUpperCase()),
    'a :CAPY-HI:',
    'map: text only'
  )
  t.is(
    c.plainText(':capy-hi: `:capy-hi:`', (text) => text.replace(':capy-hi:', '[hi]')),
    '[hi] :capy-hi:'
  )
  t.is(c.plainText('it`s'), 'it`s')
  t.is(c.plainText(undefined), '')
})

test('one line, for a quote and the room list: a block gives its first line', (t) => {
  t.alike(
    c.lineParts('see `a` and:\n```js\nfirst\nsecond\n```').map((part) => [part.type, part.text]),
    [
      ['text', 'see '],
      ['code', 'a'],
      ['text', ' and:\n'],
      ['block', 'first']
    ]
  )
  t.alike(c.lineParts(''), [])
  t.alike(
    c.blocksOf('```\na\n```\nand `b` and\n```py\nc\n```').map((part) => [part.text, part.lang]),
    [
      ['a', ''],
      ['c', 'py']
    ],
    'the blocks alone'
  )
  t.alike(c.blocksOf('no `block` here'), [])
})

// A draft as [kind, last] per line
const kinds = (value) =>
  c
    .draftLines(value)
    .map((line) => (line.last ? line.kind + '*' : line.kind))
    .join(' ')

test('the composer: the draft line by line', (t) => {
  t.is(kinds('say:\n```js\nconst a\n```\nok'), 'text open code close text')
  t.is(kinds('```js\nconst a'), 'open code*', 'a block left open runs to the end')
  t.is(kinds('```'), 'open*', 'a fence just typed')
  t.is(kinds('```\n'), 'open code*')
  t.is(kinds('```\n\n```'), 'open code close', 'an empty block, as Attach puts it')
  t.is(kinds('  ```\nx\n  ```'), 'open code close', 'fences after spaces')
  t.is(kinds('````\n```\nx\n````'), 'open code code close', 'only its own size closes it')
  t.is(kinds('```\nx\n``` more'), 'open code code*', 'a fence with more on its line is code')
  t.is(kinds('say ``` here\nx'), 'text text', 'a fence in a line opens nothing')
  t.is(kinds('```x = 1```'), 'text', 'nor one with backticks after it')
  t.is(kinds(''), 'text')
  t.is(kinds(null), 'text')
  const lines = c.draftLines('ab\n```\ncd')
  t.alike(
    lines.map(({ start, end, size }) => [start, end, size]),
    [
      [0, 2, 0],
      [3, 6, 3],
      [7, 9, 3]
    ],
    'where each line is, and its fence'
  )
  t.ok(c.hasBlock('a\n```'), 'a draft with a fence is in code')
  t.absent(c.hasBlock('a `b` c'), 'inline code is not')
})

test('the composer: whether the caret is in a block', (t) => {
  t.ok(c.blockAt('```', 3), 'right after typing the fence')
  t.ok(c.blockAt('```js\nconst a', 13))
  t.ok(c.blockAt('  ```\nx', 7), 'a fence after spaces opens its line')
  t.ok(c.blockAt('```\nx\n```', 5), 'in a closed block too')
  t.ok(c.blockAt('```\nx\n```', 9), 'on its closing fence, where Enter adds a line')
  t.ok(c.blockAt('```\nx\n```', 0), 'and at the start of its opening one')
  t.absent(c.blockAt('```\nx\n```\nmore', 14), 'after it')
  t.absent(c.blockAt('say ``` here', 12), 'a fence in a line opens nothing here')
  t.absent(c.blockAt('no fence', 3))
  t.absent(c.blockAt(null, 0))
  t.absent(c.blockAt('```', 'x'))
  t.alike(c.blockAt('a\n```js\nx\n```\nb', 9), {
    start: 2,
    end: 13,
    size: 3,
    closed: true,
    open: { kind: 'open', start: 2, end: 7, size: 3, last: false },
    close: { kind: 'close', start: 10, end: 13, size: 3, last: false }
  })
  t.ok(c.inCodeAt('a `b@c` d', 4), 'in inline code')
  t.absent(c.inCodeAt('a `b@c` d', 8))
  t.absent(c.inCodeAt('a `b', 4), 'an unclosed backtick is not code yet')
  t.ok(c.inCodeAt('```\n@a', 6))
})

test('the composer: Esc leaves a block', (t) => {
  const open = '```js\nconst a'
  const closing = c.leaveBlock(open, 13)
  t.alike(apply(open, closing).value, '```js\nconst a\n```', 'a block left open is closed')
  t.is(closing.start, 17, 'the caret after its fence')
  t.ok(closing.on, 'at the end of the fence’s line')
  const blank = '```js\nconst a\n  '
  t.is(apply(blank, c.leaveBlock(blank, 16)).value, '```js\nconst a\n```', 'on an empty last line')
  t.is(apply('```', c.leaveBlock('```', 3)).value, '```\n```', 'a fence alone')
  const closed = '```\nx\n```\nmore'
  const past = c.leaveBlock(closed, 5)
  t.alike([past.text, past.start, past.on], ['', 10, false], 'in a closed one: to the next line')
  const last = c.leaveBlock('```\nx\n```', 5)
  t.alike([last.start, last.on], [9, true], 'or the end of its fence, at the end of the draft')
  t.is(c.leaveBlock('no block', 2), null)
})

test('the composer: the selection in code', (t) => {
  const inline = c.wrapCode('run npm test now', 4, 12)
  t.alike(apply('run npm test now', inline), { value: 'run `npm test` now', selected: 'npm test' })
  t.is(inline.after, 14)
  const empty = c.wrapCode('ab', 1, 1)
  t.alike(apply('ab', empty), { value: 'a``b', selected: '' })
  t.is(empty.start, 2, 'the caret between the backticks')
  t.alike(apply('x a`b y', c.wrapCode('x a`b y', 2, 5)).value, 'x ``a`b`` y', 'two around one')
  t.alike(apply('`a`', c.wrapCode('`a`', 0, 3)).value, '`` `a` ``', 'padded')
  t.alike(apply(' a ', c.wrapCode(' a ', 0, 3)).value, '`  a  `', 'spaces at both ends kept')
  t.alike(
    apply('a`b``c', c.wrapCode('a`b``c', 0, 6)).value,
    '```\na`b``c\n```',
    'one and two inside: a block'
  )
  const text = 'look:\nline 1\n  line 2\nafter'
  const block = c.wrapCode(text, 6, 22)
  t.alike(apply(text, block), {
    value: 'look:\n```\nline 1\n  line 2\n```\nafter',
    selected: 'line 1\n  line 2'
  })
  const mid = 'say line 1\nline 2 ok'
  t.is(
    apply(mid, c.wrapCode(mid, 4, 17)).value,
    'say \n```\nline 1\nline 2\n```\n ok',
    'on lines of their own'
  )
  const trailing = 'a\nb\n'
  t.is(
    apply(trailing, c.wrapCode(trailing, 0, 4)).value,
    '```\na\nb\n```\n',
    'the last break stays out'
  )
  const forced = c.wrapCode('one', 0, 3, { block: true })
  t.alike(apply('one', forced), { value: '```\none\n```', selected: 'one' })
  t.is(forced.after, 11)
  t.is(apply('', c.wrapCode('', 0, 0, { block: true })).value, '```\n\n```', 'an empty block')
  t.is(c.wrapCode('', 0, 0, { block: true }).start, 4, 'its caret on the line inside')
  t.is(
    apply('```\nx\n```', c.wrapCode('```\nx\n```', 0, 9, { block: true })).value,
    '````\n```\nx\n```\n````',
    'a longer fence around one'
  )
  t.is(apply('ab', c.wrapCode('ab', 2, 0)).value, '`ab`', 'a selection made backwards')
  const lines = 'say: line 1\nline 2 ok\nafter'
  t.is(
    apply(lines, c.wrapCode(lines, 5, 15, { block: true, lines: true })).value,
    '```\nsay: line 1\nline 2 ok\n```\nafter',
    'with `lines`, the selected lines whole'
  )
  t.ok(c.wrapCode('a\nb', 0, 3).block, 'it says it made a block')
  t.absent(c.wrapCode('ab', 0, 2).block)
})

test('the composer: Code and Code block take code out again', (t) => {
  const text = 'run npm test now'
  const wrapped = c.toggleCode(text, 4, 12)
  const once = apply(text, wrapped)
  t.is(once.value, 'run `npm test` now')
  const back = c.toggleCode(once.value, wrapped.start, wrapped.end)
  t.alike(apply(once.value, back), { value: text, selected: 'npm test' }, 'twice is nothing')
  t.alike(
    apply('a `b c` d', c.toggleCode('a `b c` d', 2, 7)),
    { value: 'a b c d', selected: 'b c' },
    'the code with its backticks selected'
  )
  t.is(apply('`` `x` ``', c.toggleCode('`` `x` ``', 3, 6)).value, '`x`', 'padded, two around one')
  t.is(apply('a `b', c.toggleCode('a `b', 3, 4)).value, 'a ``b`', 'a lone backtick is no code')
  t.is(apply('ab', c.toggleCode('ab', 1, 1)).value, 'a``b', 'nothing selected: a pair')

  const block = c.toggleCode('x\none\ntwo\ny', 2, 9, { block: true })
  const fenced = apply('x\none\ntwo\ny', block)
  t.is(fenced.value, 'x\n```\none\ntwo\n```\ny')
  t.ok(block.block)
  t.is(block.after, 17, 'the caret goes after it')
  t.alike(
    apply(fenced.value, c.toggleCode(fenced.value, 6, 13, { block: true })),
    { value: 'x\none\ntwo\ny', selected: 'one\ntwo' },
    'its lines selected: out again'
  )
  t.is(
    apply(fenced.value, c.toggleCode(fenced.value, 2, 17)).value,
    'x\none\ntwo\ny',
    'the block with its fences selected, by Code'
  )
  t.is(apply('a\nb', c.toggleCode('a\nb', 0, 3)).value, '```\na\nb\n```', 'Code on lines: a block')
  t.is(apply('```\n\n```', c.toggleCode('```\n\n```', 4, 4, { block: true })).value, '')
  t.is(
    apply('a\n```\n\n```', c.toggleCode('a\n```\n\n```', 6, 6, { block: true })).value,
    'a',
    'an empty block, out again with its line break'
  )
  t.is(
    apply('a\n```\n\n```\nb', c.toggleCode('a\n```\n\n```\nb', 6, 6, { block: true })).value,
    'a\nb'
  )
  t.is(c.toggleCode('```\nab\n```', 5, 5), null, 'nothing in a block: it is code already')
  t.is(c.toggleCode('```\nab\n```', 4, 5), null)
  t.is(
    apply('one', c.toggleCode('one', 0, 0, { block: true })).value,
    '```\n\n```\none',
    'an empty block where the caret is'
  )
})

test('the composer: Tab and Shift+Tab in a block, Enter keeps the indentation', (t) => {
  const value = '```\nfoo\nbar\n```'
  const tab = c.indentLines(value, 7, 7)
  t.alike(apply(value, tab).value, '```\nfoo\t\nbar\n```', 'a tab at the caret')
  t.is(tab.start, 8)
  const both = c.indentLines(value, 4, 11)
  t.alike(apply(value, both), { value: '```\n\tfoo\n\tbar\n```', selected: '\tfoo\n\tbar' })
  t.is(
    apply('```\nfoo\n\nbar', c.indentLines('```\nfoo\n\nbar', 4, 12, { unit: '  ' })).value,
    '```\n  foo\n\n  bar',
    'blank lines stay blank, and another unit'
  )
  t.is(
    apply('```\nfoo\nbar\n', c.indentLines('```\nfoo\nbar\n', 4, 12)).value,
    '```\n\tfoo\n\tbar\n',
    'a selection ending at a line break leaves the next line'
  )
  const indented = '```\n      foo\n\tbar\n ba\n```'
  const out = c.indentLines(indented, 4, 22, { out: true })
  t.is(apply(indented, out).value, '```\n  foo\nbar\nba\n```', 'a tab or four spaces off each')
  const caret = c.indentLines('```\n    foo', 10, 10, { out: true })
  t.alike(apply('```\n    foo', caret).value, '```\nfoo')
  t.is(caret.start, 6, 'the caret moves with its line')
  const early = c.indentLines('```\n    foo', 5, 5, { out: true })
  t.is(early.start, 4, 'never before its line')
  t.is(apply('```\n\t\tx', c.indentLines('```\n\t\tx', 7, 7, { out: true })).value, '```\n\tx')
  t.is(c.indentLines('```\nfoo', 5, 5, { out: true }), null, 'nothing to take off')

  const line = c.newLine('```\n    foo', 11, 11)
  t.alike(apply('```\n    foo', line).value, '```\n    foo\n    ')
  t.is(line.start, 16)
  t.is(apply('```js', c.newLine('```js', 5, 5)).value, '```js\n', 'the fence line has none')
  t.is(apply('```\n\tab', c.newLine('```\n\tab', 6, 7)).value, '```\n\ta\n\t', 'over a selection')
})

test('the composer: what a paste offers as code', (t) => {
  t.ok(c.looksLikeCode('function f() {\n  return 1\n}'))
  t.ok(c.looksLikeCode('if x:\r\n\tpass'), 'Windows line breaks, a tab')
  t.absent(c.looksLikeCode('  just one line'), 'one line')
  t.absent(c.looksLikeCode('two\nlines'), 'nothing indented')
  t.absent(c.looksLikeCode('a\n   \nb'), 'a line of spaces is not indentation')
  t.absent(c.looksLikeCode('```\n  fenced\n```'), 'already fenced')
  t.absent(c.looksLikeCode(null))
})

test('a language is one word', (t) => {
  t.ok(c.LANG.test('typescript'))
  t.absent(c.LANG.test('two words'))
  t.absent(c.LANG.test('x'.repeat(33)))
  t.absent(c.LANG.test('<script>'))
})
