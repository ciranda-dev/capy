const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { codeRanges } = require('capy-worker/lib/code')

// Code in messages: the window reads a message's code (renderer/js/code.js, evaluated here as
// test/code-renderer.js does) as the worker does (capy-worker's workers/lib/code.js, whose own
// tests, and the link previews' of code, are capy-worker's test/code.js)
const SOURCE = fs
  .readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'code.js'), 'utf8')
  .replace(/^export /gm, '')
// eslint-disable-next-line no-new-func
const renderer = new Function(SOURCE + '\nreturn { codeRanges }')()

test('the worker and the window read the same code', (t) => {
  const corpus = [
    'run `npm test` now',
    '```python\ndef f():\n    return 1\n```',
    '``a ` b`` and `c`',
    '````\n```js\nx\n```\n````',
    '`a``',
    '`a\n`b`',
    '```return\n```',
    '```  ts  \nok\n```',
    '```\ncode\n   ```',
    '`a ``` b`\n```\nz\n```',
    '``` ```',
    '```\n\t\n```',
    '```\nnever closed',
    '```js\nx',
    'say ```\nx',
    '```two words\nx',
    '```\n```\nfoo',
    '  ```\nx',
    '```js\n  \n',
    '```\na\n```\nb\n```\nc'
  ]
  // and texts of backticks, letters, spaces and line breaks, from a seeded draw
  let seed = 15
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const pieces = ['`', '``', '```', '````', 'a', 'js', ' ', '\n', '\t', 'x y']
  for (let i = 0; i < 400; i++) {
    let text = ''
    const length = 1 + Math.floor(next() * 24)
    for (let j = 0; j < length; j++) text += pieces[Math.floor(next() * pieces.length)]
    corpus.push(text)
  }
  let same = 0
  for (const text of corpus) {
    if (JSON.stringify(codeRanges(text)) === JSON.stringify(renderer.codeRanges(text))) same++
    else t.fail('they differ on ' + JSON.stringify(text))
  }
  t.is(same, corpus.length, `the same ranges for ${corpus.length} texts`)
})
