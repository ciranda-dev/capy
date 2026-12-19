const test = require('brittle')
const { MAX_URL, externalUrl, openExternalLink } = require('../electron/links')

// a link from a message opens in the default browser, and electron/links.js decides what may: http
// or https with a host, no credentials, nothing hidden in it, at most MAX_URL characters

test('http and https links open, as the URL parser writes them', (t) => {
  t.is(
    externalUrl('https://en.wikipedia.org/wiki/Capybara'),
    'https://en.wikipedia.org/wiki/Capybara'
  )
  t.is(externalUrl('http://example.com'), 'http://example.com/')
  t.is(externalUrl('HTTPS://Example.COM/a?b=1#c'), 'https://example.com/a?b=1#c')
  t.is(externalUrl('https://example.com:8443/x'), 'https://example.com:8443/x')
  t.is(externalUrl('http://192.168.1.1/'), 'http://192.168.1.1/', 'the browser loads it, not Capy')
  t.is(externalUrl('https://xn--80ak6aa92e.com/'), 'https://xn--80ak6aa92e.com/')
})

test('other schemes never open', (t) => {
  for (const link of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'blob:https://example.com/x',
    'ftp://example.com/',
    'mailto:ana@example.com',
    'zoommtg://zoom.us/join',
    'pear://abc',
    'chrome://settings',
    'about:blank',
    'vbscript:x'
  ]) {
    t.is(externalUrl(link), null, link)
  }
})

test('credentials, hidden characters, spaces and junk never open', (t) => {
  t.is(externalUrl('https://user@example.com/'), null, 'a user name')
  t.is(externalUrl('https://user:pass@example.com/'), null, 'a password')
  t.is(externalUrl('https://:pass@example.com/'), null, 'a password alone')
  t.is(externalUrl('https://example.com/‮gnp.exe'), null, 'a bidi override')
  t.is(externalUrl('https://exa​mple.com/'), null, 'a zero-width space')
  t.is(externalUrl('https://example.com/\n'), null, 'a control character')
  t.is(externalUrl('https://example.com/ a'), null, 'a space')
  t.is(externalUrl(' https://example.com/'), null, 'a leading space')
  t.is(externalUrl('https://'), null, 'no host')
  t.is(externalUrl('not a link'), null)
  t.is(externalUrl(''), null)
  for (const value of [null, undefined, 42, {}, ['https://example.com/'], true]) {
    t.is(externalUrl(value), null, String(value))
  }
})

test('at most MAX_URL characters, before and after the parser', (t) => {
  const base = 'https://example.com/'
  const fits = base + 'a'.repeat(MAX_URL - base.length)
  t.is(externalUrl(fits), fits)
  t.is(externalUrl(fits + 'a'), null, 'one too many')
  // the parser escapes what it must: a link that fits typed but not written is refused too
  const grows = base + '{'.repeat(MAX_URL - base.length)
  t.is(grows.length, MAX_URL)
  t.is(externalUrl(grows), null)
})

test('openExternalLink opens only what externalUrl takes, and never rejects', async (t) => {
  const opened = []
  const open = (href) => {
    opened.push(href)
    return Promise.resolve()
  }
  t.is(await openExternalLink('https://example.com', open), true)
  t.is(await openExternalLink('javascript:alert(1)', open), false)
  t.is(await openExternalLink('file:///etc/passwd', open), false)
  t.alike(opened, ['https://example.com/'])

  const error = console.error
  const logged = []
  console.error = (...args) => logged.push(args.join(' '))
  try {
    t.is(
      await openExternalLink('https://example.com/', () => Promise.reject(new Error('no browser'))),
      false
    )
    t.is(await openExternalLink('https://example.com/', () => Promise.reject('plain')), false)
    t.is(
      await openExternalLink('https://example.com/', () => {
        throw new Error('thrown')
      }),
      false
    )
  } finally {
    console.error = error
  }
  t.is(logged.length, 3)
  t.ok(logged[0].includes('no browser'))
})
