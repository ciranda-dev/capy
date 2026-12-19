const test = require('brittle')
const fs = require('fs')
const path = require('path')

// The links in a message's text (renderer/js/links.js): an ES module with no imports, read and
// evaluated here as test/zoom.js does. It reads links as the link previews do
// (workers/lib/linkpreview.js), every one of them, and only what electron/links.js would open
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'links.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
// eslint-disable-next-line no-new-func
const l = new Function(SOURCE + '\nreturn { URL_IN_TEXT, TRAILING, MAX_URL, linkOf, linksIn }')()
const preview = require('capy-worker/lib/linkpreview')
const main = require('../electron/links')

const hrefs = (text) => l.linksIn(text).map((link) => link.href)

test('every link of a text, where it is, without a sentence’s last dot', (t) => {
  const text = 'See https://example.com/a, and (http://example.org/b). Then https://x.io/?q=1!'
  const links = l.linksIn(text)
  t.alike(
    links.map(({ text }) => text),
    ['https://example.com/a', 'http://example.org/b', 'https://x.io/?q=1']
  )
  for (const link of links) t.is(text.slice(link.start, link.end), link.text)
  t.alike(hrefs('https://Example.com'), ['https://example.com/'], 'href is as the parser writes it')
  t.alike(hrefs('«https://example.com/x»'), ['https://example.com/x'])
  t.alike(hrefs('<https://example.com/x>'), ['https://example.com/x'])
  t.alike(hrefs('"https://example.com/x"'), ['https://example.com/x'])
  t.alike(hrefs('https://ar.wikipedia.org/wiki/كابيبارا'), [
    'https://ar.wikipedia.org/wiki/%D9%83%D8%A7%D8%A8%D9%8A%D8%A8%D8%A7%D8%B1%D8%A7'
  ])
  t.alike(l.linksIn('no links here'), [])
  t.alike(l.linksIn(null), [])
})

test('what isn’t http or https never becomes a link', (t) => {
  for (const text of [
    'javascript:alert(1)',
    'click javascript://example.com/%0aalert(1)',
    'file:///etc/passwd',
    'data:text/html,hi',
    'ftp://example.com/',
    'zoommtg://zoom.us/join',
    'xhttps://example.com/',
    'https://',
    'https://user:pass@example.com/',
    'https://user@example.com/'
  ]) {
    t.alike(l.linksIn(text), [], text)
  }
  t.is(l.linkOf('javascript:alert(1)'), null)
  t.is(l.linkOf('https://example.com/‮gnp.exe'), null)
  t.is(l.linkOf('https://example.com/ x'), null)
  t.is(l.linkOf('https://example.com/' + 'a'.repeat(l.MAX_URL)), null)
  t.is(l.linkOf('https://example.com/' + '{'.repeat(l.MAX_URL - 20)), null, 'too long once written')
  t.is(l.linkOf(''), null)
  t.is(l.linkOf(42), null)
  t.is(l.linkOf('nope'), null)
})

test('the same rules as the link previews and the main process', (t) => {
  t.is(l.URL_IN_TEXT.source, /\bhttps?:\/\/[^\s<>"'`]+/gi.source)
  t.is(l.MAX_URL, main.MAX_URL)
  const text = 'a https://example.com/one. b https://example.org/two) c https://example.net'
  // the first link the window shows is the one a card may be of
  t.is(l.linksIn(text)[0].text, preview.firstLink(text))
  for (const link of l.linksIn(text)) t.is(main.externalUrl(link.href), link.href)
})
