const test = require('brittle')
const fs = require('fs')
const path = require('path')
const z32 = require('z32')
const BlindPairing = require('blind-pairing')
const link = require('../electron/link')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'invite.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
// eslint-disable-next-line no-new-func
const invite = new Function(
  SOURCE +
    '\nreturn { INVITE_LENGTH, SECURE_LENGTH, tidyInvite, isInvite, inviteLink, isLink, parseInvite, checkInvite, deviceLinkOf, isDeviceLink, DEVICE_LINK, CONTACT_LINK, contactKeyOf, isContactLink }'
)()

const key = () => {
  const bytes = new Uint8Array(32)
  for (let i = 0; i < 32; i++) bytes[i] = Math.floor(Math.random() * 256)
  return Buffer.from(bytes)
}
const OPEN = z32.encode(BlindPairing.createInvite(key()).invite)
const SECURE = z32.encode(
  BlindPairing.createInvite(key(), { expires: Date.now() + 86400000 }).invite
)

test('a blind-pairing invite is 106 characters of z32, a secure room’s 112', (t) => {
  t.is(OPEN.length, invite.INVITE_LENGTH)
  t.is(SECURE.length, invite.SECURE_LENGTH)
  t.ok(invite.isInvite(OPEN) && invite.isInvite(SECURE))
  t.absent(invite.isInvite(OPEN.toUpperCase()), 'a tidy value only')
  t.absent(invite.isInvite(42))
})

test('the invite as pasted or scanned: spaces dropped, any case', (t) => {
  t.is(invite.parseInvite(OPEN), OPEN)
  t.is(invite.parseInvite(SECURE), SECURE)
  t.is(
    invite.parseInvite(' ' + OPEN.slice(0, 50) + '\n' + OPEN.slice(50).toUpperCase() + '\t'),
    OPEN
  )
  t.is(invite.tidyInvite(' A b\nC '), 'abc')
  for (const wrong of [
    '',
    null,
    42,
    OPEN.slice(1),
    OPEN + 'y',
    OPEN.slice(0, 105) + 'l',
    OPEN.slice(0, 105) + '0',
    'Join my room: ' + OPEN,
    'https://example.com/join/' + OPEN,
    'pear://' + OPEN
  ]) {
    t.is(invite.parseInvite(wrong), null, `refused: ${String(wrong).slice(0, 24)}`)
  }
  t.is(invite.parseInvite('x'.repeat(5000)), null, 'past any link of an invite')
})

test('capy://join/<invite> and its other forms read', (t) => {
  for (const [text, label] of [
    ['capy://join/' + OPEN, 'the canonical form'],
    ['capy://join/' + OPEN + '/', 'a trailing slash'],
    ['CAPY://JOIN/' + OPEN.toUpperCase(), 'upper case'],
    ['capy://join?invite=' + OPEN, '?invite='],
    ['capy://join?room=x&invite=' + OPEN + '&from=chat', 'among other parameters'],
    ['capy://join?invite=' + OPEN.slice(0, 50) + '%20' + OPEN.slice(50), 'escaped'],
    ['capy://join?invite=' + OPEN.slice(0, 50) + '+' + OPEN.slice(50), 'a + for a space'],
    ['capy://' + OPEN, 'capy://<invite>'],
    ['capy:' + OPEN, 'capy:<invite>'],
    ['capy://join#' + OPEN, 'a fragment']
  ]) {
    t.is(invite.parseInvite(text), OPEN, label)
  }
  t.is(invite.parseInvite('capy://join/' + SECURE), SECURE, 'a secure room’s, as its join takes it')
  t.ok(invite.isLink('  capy://join/x'))
  t.absent(invite.isLink('https://x'))
  t.absent(invite.isLink(null))
})

test('the link Capy gives is a web link, and it reads back like the capy:// form', (t) => {
  t.is(invite.inviteLink(OPEN), 'https://capy.ciranda.dev/join#' + OPEN)
  t.is(invite.inviteLink('nope'), '', 'no link for what is no invite')
  for (const [text, label] of [
    [invite.inviteLink(OPEN), 'the form Capy gives'],
    ['  https://capy.ciranda.dev/join#' + OPEN + '\n', 'spaces around it'],
    ['HTTPS://CAPY.CIRANDA.DEV/JOIN#' + OPEN.toUpperCase(), 'upper case'],
    ['https://capy.ciranda.dev/join/' + OPEN, 'in the path'],
    ['https://capy.ciranda.dev/join?invite=' + OPEN, '?invite=']
  ]) {
    t.is(invite.parseInvite(text), OPEN, label)
  }
  t.is(invite.parseInvite('https://capy.ciranda.dev/join#' + SECURE), SECURE, 'a secure room’s')
  for (const wrong of [
    'https://capy.ciranda.dev/joinx#' + OPEN,
    'https://capy.ciranda.dev/downloads#' + OPEN,
    'http://capy.ciranda.dev/join#' + OPEN,
    'https://evil.example/join#' + OPEN,
    'https://capy.ciranda.dev.evil.example/join#' + OPEN
  ]) {
    t.is(invite.parseInvite(wrong), null, 'refused: ' + wrong.slice(0, 40))
  }
  t.alike(
    invite.checkInvite('https://capy.ciranda.dev/join').state,
    'alphabet',
    'a web link with no invite'
  )
})

test('a link that holds no invite says so, as the join field does', (t) => {
  const state = (text) => {
    const r = invite.checkInvite(text)
    return [r.state, r.count, r.total, r.invite]
  }
  t.alike(state(''), ['empty', 0, 106, null])
  t.alike(state('   '), ['empty', 0, 106, null])
  t.alike(state('hello!'), ['alphabet', 6, 106, null])
  t.alike(state(OPEN.slice(0, 40)), ['length', 40, 106, null])
  t.alike(state(OPEN + 'yyy'), ['length', 109, 112, null])
  t.alike(state(OPEN), ['ok', 106, 106, OPEN])
  t.alike(state('capy://join'), ['alphabet', 0, 106, null])
  t.alike(state('capy://join/' + OPEN.slice(3)), ['alphabet', 0, 106, null])
  t.alike(state('capy://join?invite='), ['alphabet', 0, 106, null])
  t.alike(state('capy://join?invite=' + OPEN.slice(0, 30)), ['length', 30, 106, null])
  t.alike(
    state('capy://join?invite=%E0%A4%A'),
    ['alphabet', 8, 106, null],
    'a broken escape stays as it is'
  )
  t.alike(state('capy://join#nope'), ['alphabet', 0, 106, null])
})

test('main keeps the newest capy:// link for the window, once', (t) => {
  t.is(link.linkOf('  capy://join/' + OPEN + '\n'), 'capy://join/' + OPEN)
  t.is(link.linkOf('CAPY://join/x'), 'CAPY://join/x')
  t.is(link.linkOf('https://capy.ciranda.dev'), null)
  t.is(link.linkOf(42), null)
  t.is(link.linkOf('capy://' + 'x'.repeat(link.MAX_LINK)), null, 'not past MAX_LINK')
  t.is(link.linkOf('other://join/x', 'other'), 'other://join/x', 'the protocol main registered')
  t.is(
    link.linkIn(['/x/Electron', 'main.js', '--storage', '/tmp/a', 'capy://join/' + OPEN]),
    'capy://join/' + OPEN
  )
  t.is(link.linkIn(['/x/Electron', '--no-updates']), null)
  t.is(link.linkIn(null), null)
  const inbox = link.createInbox()
  t.absent(inbox.has())
  t.is(inbox.take(), null, 'nothing waits')
  inbox.put('capy://join/a')
  inbox.put('capy://join/b')
  t.ok(inbox.has())
  t.is(inbox.take(), 'capy://join/b', 'the newest wins')
  t.is(inbox.take(), null, 'taken once')
})

test('1.0.12: capy://device/ is a link of its own kind, every other form joins', (t) => {
  t.is(link.kindOf('capy://device/' + OPEN), 'device')
  t.is(link.kindOf('  CAPY://DEVICE/' + OPEN.toUpperCase() + '\n'), 'device', 'any case')
  t.is(link.kindOf('capy://device?invite=' + OPEN), 'device')
  t.is(link.kindOf('capy:device/' + OPEN), 'device')
  t.is(link.kindOf('capy://device'), 'device', 'onboarding says it holds no invite')
  for (const text of [
    'capy://join/' + OPEN,
    'capy://join?invite=' + OPEN,
    'capy://join#' + OPEN,
    'capy://' + OPEN,
    'capy:' + OPEN,
    'capy://join',
    'capy://devices/' + OPEN,
    'capy://joindevice/' + OPEN
  ]) {
    t.is(link.kindOf(text), 'join', text.slice(0, 24))
  }
  t.is(link.kindOf('https://capy.ciranda.dev/device/x'), null)
  t.is(link.kindOf(null), null)
  t.is(link.kindOf('other://device/x', 'other'), 'device', 'the protocol main registered')
  t.alike(link.KINDS, ['join', 'device'])
})

test('a kind takes only a link of that kind, and leaves any other waiting', (t) => {
  const inbox = link.createInbox()
  inbox.put('capy://join/' + OPEN)
  t.is(inbox.take('device'), null, 'onboarding leaves a join link')
  t.ok(inbox.has(), 'it still waits, for the chats')
  t.is(inbox.take('join'), 'capy://join/' + OPEN)
  t.absent(inbox.has())

  inbox.put('capy://device/' + OPEN)
  t.is(inbox.take('join'), null)
  t.is(inbox.take('nope'), null, 'a kind it doesn’t know takes nothing')
  t.is(inbox.take('device'), 'capy://device/' + OPEN)
  t.is(inbox.take('device'), null, 'taken once')

  inbox.put('capy://device/' + OPEN)
  t.is(inbox.take(), 'capy://device/' + OPEN, 'no kind takes whatever waits (the chats)')
  inbox.put('capy://join/' + OPEN)
  t.is(inbox.take(null), 'capy://join/' + OPEN)
  t.is(inbox.take('join'), null, 'nothing waits')
})

test('a device link reads as one, and holds no room invite', (t) => {
  const DEVICE = z32.encode(
    BlindPairing.createInvite(key(), { expires: Date.now() + 600000 }).invite
  )
  const link = 'capy://device/' + DEVICE
  t.is(invite.DEVICE_LINK, 'capy://device/')
  t.is(invite.deviceLinkOf(link), link)
  t.is(invite.deviceLinkOf('  CAPY://DEVICE/' + DEVICE.toUpperCase() + '/ \n'), link, 'tidied')
  t.is(invite.deviceLinkOf('capy://device/' + DEVICE.slice(0, 50)), null, 'cut short')
  t.is(invite.deviceLinkOf('capy://join/' + DEVICE), null, 'a room link')
  t.is(invite.deviceLinkOf(DEVICE), null, 'an invite alone is no device link')
  t.is(invite.deviceLinkOf(42), null)
  t.is(invite.deviceLinkOf('capy://device/' + 'x'.repeat(5000)), null, 'too long')
  t.ok(invite.isDeviceLink('capy://device/abc'), 'its start, whatever follows')
  t.absent(invite.isDeviceLink('capy://join/' + OPEN))
  t.absent(invite.isDeviceLink(null))
  t.is(invite.parseInvite(link), null)
  t.is(invite.checkInvite(link).state, 'alphabet', 'a link that holds no invite')
  t.is(invite.parseInvite('capy://join/' + OPEN), OPEN, 'a room link still joins')
})

test('a contact link or key reads as the key, in any of its forms', (t) => {
  const Z32 = z32.encode(key())
  const HEX = key().toString('hex')
  t.is(Z32.length, 52)
  t.is(invite.CONTACT_LINK, 'capy://contact/')
  t.is(invite.contactKeyOf('capy://contact/' + Z32), Z32)
  t.is(invite.contactKeyOf('  CAPY://CONTACT/' + Z32.toUpperCase() + '/ \n'), Z32, 'tidied')
  t.is(invite.contactKeyOf(Z32), Z32, 'the key alone')
  t.is(invite.contactKeyOf(HEX.toUpperCase()), HEX, 'or in hex')
  t.is(invite.contactKeyOf('capy://contact/' + HEX), HEX)
  t.is(invite.contactKeyOf(Z32.slice(1)), null, 'cut short')
  t.is(invite.contactKeyOf(HEX.slice(1)), null)
  t.is(invite.contactKeyOf('capy://join/' + Z32), null, 'a room link')
  t.is(invite.contactKeyOf(OPEN), null, 'an invite is no key')
  t.is(invite.contactKeyOf('capy://contact/' + 'y'.repeat(5000)), null, 'too long')
  t.is(invite.contactKeyOf(42), null)
  const SECRET = z32.encode(key())
  t.is(invite.contactKeyOf('capy://contact/' + Z32 + '/' + SECRET), Z32, 'with its secret')
  t.is(invite.contactKeyOf(' capy://contact/' + Z32 + '/' + SECRET.toUpperCase() + '/'), Z32)
  t.is(invite.contactKeyOf(Z32 + '/' + SECRET), Z32)
  t.is(
    invite.contactKeyOf('capy://contact/' + Z32 + '/' + SECRET.slice(1)),
    null,
    'a secret cut short'
  )
  t.is(invite.contactKeyOf('capy://contact/' + Z32 + '/' + SECRET + '/' + SECRET), null)
  t.is(
    invite.contactKeyOf('capy://contact/' + Z32 + '/' + 'y'.repeat(600)),
    null,
    'as long as the worker reads'
  )
  t.ok(invite.isContactLink('capy://contact/abc'), 'its start, whatever follows')
  t.absent(invite.isContactLink(Z32), 'a bare key is no link')
  t.absent(invite.isContactLink('capy://join/' + OPEN))
  t.absent(invite.isContactLink(null))
})
