const test = require('brittle')
const fs = require('fs')
const path = require('path')
const z32 = require('z32')
const BlindPairing = require('blind-pairing')
const link = require('../electron/link')

// capy:// invite links: renderer/js/invite.js reads the invite in a pasted text, a scanned code or
// a link by the join dialog's rules (an ES module with no imports, read and evaluated here as
// test/code-renderer.js does), and electron/link.js keeps the link the system opened Capy with for
// the window
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'invite.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
// eslint-disable-next-line no-new-func
const invite = new Function(
  SOURCE +
    '\nreturn { INVITE_LENGTH, SECURE_LENGTH, tidyInvite, isInvite, inviteLink, isLink, parseInvite, checkInvite, deviceLinkOf, isDeviceLink, DEVICE_LINK }'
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
    'https://capy.ciranda.dev/join/' + OPEN,
    'pear://' + OPEN
  ]) {
    t.is(invite.parseInvite(wrong), null, `refused: ${String(wrong).slice(0, 24)}`)
  }
  t.is(invite.parseInvite('x'.repeat(5000)), null, 'past any link of an invite')
})

test('capy://join/<invite> is the link Capy gives, and the other forms read too', (t) => {
  t.is(invite.inviteLink(OPEN), 'capy://join/' + OPEN)
  t.is(invite.inviteLink('nope'), '', 'no link for what is no invite')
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
  // a second launch's argv: the electron binary, the app, its flags, then the link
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

// capy://device/<invite> adds a device to an account (the words device makes it, onboarding reads
// it); it never fills the Join dialog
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
  // ...and the Join dialog's reader finds no room in it
  t.is(invite.parseInvite(link), null)
  t.is(invite.checkInvite(link).state, 'alphabet', 'a link that holds no invite')
  t.is(invite.parseInvite('capy://join/' + OPEN), OPEN, 'a room link still joins')
})
