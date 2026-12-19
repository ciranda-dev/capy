const test = require('brittle')
const fs = require('fs')
const path = require('path')

// What "Open this link?" says of an address (renderer/js/link-host.js): an ES module with no
// imports, read and evaluated here as test/links-renderer.js does. The host is the real one
// (punycode, as the browser asks for it), decoded it says what it reads as, and a lookalike's host
// (another alphabet, or alphabets mixed in one label) always asks
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'link-host.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
// eslint-disable-next-line no-new-func
const l = new Function(
  SOURCE + '\nreturn { describeLink, looksLikeAnother, mixesScripts, decodeLabel }'
)()

test('a plain address: its host, the whole of it, nothing to warn about', (t) => {
  const info = l.describeLink('https://www.youtube.com/watch?v=abc')
  t.alike(info, {
    host: 'www.youtube.com',
    href: 'https://www.youtube.com/watch?v=abc',
    shown: 'www.youtube.com',
    punycode: false,
    mixed: false
  })
  t.is(l.looksLikeAnother(info), false)
})

test('a lookalike shows its real host and what it reads as, and always asks', (t) => {
  const cyrillicA = l.describeLink('https://аpple.com/login')
  t.is(cyrillicA.host, 'xn--pple-43d.com', 'the host as the browser asks for it')
  t.is(cyrillicA.shown, 'аpple.com', 'what it reads as')
  t.ok(cyrillicA.punycode && cyrillicA.mixed, 'Latin and Cyrillic in one label')
  t.ok(l.looksLikeAnother(cyrillicA))

  const allCyrillic = l.describeLink('https://xn--80ak6aa92e.com/')
  t.is(allCyrillic.shown, 'аррӏе.com')
  t.ok(allCyrillic.punycode && !allCyrillic.mixed, 'one alphabet, but not Latin')
  t.ok(l.looksLikeAnother(allCyrillic))

  const umlaut = l.describeLink('https://münchen.de/')
  t.is(umlaut.host, 'xn--mnchen-3ya.de')
  t.is(umlaut.shown, 'münchen.de')
  t.ok(umlaut.punycode && !umlaut.mixed, 'ü is Latin: no mix, still asked for every time')
})

test('Japanese and Korean write their scripts together: not a mix', (t) => {
  t.is(l.mixesScripts('例えばカタカナ'), false)
  t.is(l.mixesScripts('한국語'), false)
  t.is(l.mixesScripts('pаypal'), true, 'a Cyrillic а among Latin letters')
  t.is(l.mixesScripts('abc-123'), false, 'digits and hyphens are no alphabet')
  t.is(l.mixesScripts('παypal'), true)
})

test('punycode decodes as RFC 3492 says, and what is not valid stays as it is', (t) => {
  t.is(l.decodeLabel('pple-43d'), 'аpple')
  t.is(l.decodeLabel('r8jz45g'), '例え')
  t.is(l.decodeLabel('hxargifdar'), 'ελληνικά')
  t.is(l.decodeLabel('zz'), null)
  t.is(l.decodeLabel(''), null)
  t.is(l.decodeLabel('é-abc'), null, 'its basic part is ASCII')
  t.is(l.decodeLabel('a'.repeat(64)), null, 'a label is 63 characters at most')
  t.is(l.describeLink('http://xn--zz.com/').shown, 'xn--zz.com', 'shown as the browser has it')
})

test('only http and https are described', (t) => {
  t.is(l.describeLink('javascript:alert(1)'), null)
  t.is(l.describeLink('file:///etc/passwd'), null)
  t.is(l.describeLink('not a url'), null)
  t.is(l.looksLikeAnother(null), false)
})
