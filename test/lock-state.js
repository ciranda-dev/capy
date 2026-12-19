const test = require('brittle')
const b4a = require('b4a')
const lockstate = require('../electron/lockstate')

// While Capy is locked nothing outside the lock screen works or shows, and main's lock
// moves only on the main worker's word (who is signed in, a PIN reset), never on the window's.
// electron/lockstate.js holds the rules; electron/shell.js applies them to the popover, the
// menus, the badge and the commands
const frame = (message) => b4a.from(JSON.stringify(message))

test('the lock counts while someone is signed in, or before the worker said who', (t) => {
  const lock = lockstate.createLock()
  t.absent(lock.locked, 'nothing held yet')
  lock.lock()
  t.ok(lock.held)
  t.ok(lock.locked, 'held, and no worker has said who uses this computer: it counts')
  t.absent(lock.identity('none'), 'the first frame opens nothing')
  t.ok(lock.held, 'main still holds its lock')
  t.absent(lock.locked, 'nobody signed in: nothing to keep, onboarding works')
  t.absent(lock.signedIn)
  lock.unlock()
  t.absent(lock.held)
  t.absent(lock.locked)
})

test('a sign-in during the worker’s life opens the lock; its first frame never does', (t) => {
  const lock = lockstate.createLock()
  lock.lock()
  t.absent(lock.identity('ready'), 'a launch, signed in: the first frame opens nothing')
  t.ok(lock.locked)
  t.absent(lock.identity('ready'), 'the same again (a profile change, a window attaching)')
  t.ok(lock.locked)

  const fresh = lockstate.createLock()
  fresh.lock()
  fresh.identity('none') // the page loaded with nobody signed in, and a PIN set before a log out
  t.ok(fresh.held)
  t.ok(fresh.identity('ready'), 'signed in with the 24 words: the lock opens')
  t.absent(fresh.held)
  t.absent(fresh.locked)

  const restore = lockstate.createLock()
  restore.lock()
  restore.identity('none')
  t.ok(restore.identity('pairing'), 'the words typed, waiting for another device: signed in')
  t.absent(restore.held)

  const linking = lockstate.createLock()
  linking.lock()
  linking.identity('none')
  t.absent(linking.identity('linking'), 'a device waiting to be let in is nobody signed in yet')
  t.ok(linking.held)
  t.absent(linking.locked)
  t.ok(linking.identity('ready'), 'let in by another device’s Accept: it opens')
  t.absent(linking.held)

  const unknown = lockstate.createLock()
  unknown.lock()
  unknown.identity('none')
  t.absent(unknown.identity('something new'), 'a state it doesn’t know is nobody signed in')
  t.ok(unknown.held)
})

test('a worker started again that is signed in from its first frame keeps the lock', (t) => {
  const lock = lockstate.createLock()
  lock.lock()
  lock.identity('none')
  lock.spawned() // the worker crashed and came back (electron/revive.js), or Try again
  t.absent(lock.identity('ready'), 'its first frame says how things are, and opens nothing')
  t.ok(lock.held)
  t.ok(lock.locked)
  t.absent(lock.identity('ready'))
  t.ok(lock.locked)

  const again = lockstate.createLock()
  again.lock()
  again.identity('ready')
  again.spawned()
  again.identity('none') // its first frame
  t.ok(again.identity('ready'), 'a sign-in after that, in the same worker’s life, opens it')
  t.absent(again.held)
})

test('a sign-in with nothing held opens nothing, and a lock after it holds', (t) => {
  const lock = lockstate.createLock()
  lock.identity('none')
  t.absent(lock.identity('ready'), 'nothing was held')
  lock.lock()
  t.ok(lock.locked)
  t.absent(lock.identity('ready'))
  t.ok(lock.locked, 'still signed in: the lock stays')
  lock.identity('none') // logged out, or removed by another device of the account
  t.absent(lock.locked, 'nobody signed in any more')
})

test('identity frames: their state from the first bytes only', (t) => {
  t.is(lockstate.identityOf(frame({ type: 'identity', state: 'none' })), 'none')
  const photo = 'x'.repeat(200000) // a profile photo after the state is never read
  t.is(
    lockstate.identityOf(
      frame({ type: 'identity', state: 'ready', me: { name: 'Ana', photo, words: 'never' } })
    ),
    'ready'
  )
  t.is(lockstate.identityOf(frame({ type: 'identity', state: 'pairing', me: {} })), 'pairing')
  t.is(lockstate.identityOf(frame({ type: 'identity', state: 'linking' })), 'linking')
  t.is(lockstate.identityOf('{"type":"identity","state":"ready"}'), 'ready', 'a string too')
  t.is(lockstate.identityOf(frame({ type: 'identity' })), null, 'no state')
  t.is(lockstate.identityOf(frame({ state: 'ready', type: 'identity' })), null, 'not as sent')
  t.is(lockstate.identityOf(frame({ type: 'identity-x', state: 'ready' })), null)
  t.is(lockstate.identityOf(frame({ type: 'rooms', rooms: [] })), null)
  t.is(lockstate.identityOf(b4a.from('updating')), null, 'a legacy string')
  t.is(lockstate.identityOf(b4a.alloc(4000)), null, 'audio')
  t.is(lockstate.identityOf('{"type":"identity","state":"' + 'r'.repeat(80) + '"}'), null)
  t.is(lockstate.identityOf('{"type":"identity","state":""}'), null)
  t.is(lockstate.identityOf(null), null)
  t.is(lockstate.identityOf(42), null)
})

test('PIN reset frames are main’s alone, and only exactly the worker’s word counts', (t) => {
  t.is(lockstate.pinResetOf(frame({ type: 'pin-reset', why: 'proof' })), 'proof')
  t.is(lockstate.pinResetOf(frame({ type: 'pin-reset', why: 'erased' })), 'erased')
  t.is(lockstate.pinResetOf('{"type":"pin-reset","why":"proof"}'), 'proof', 'a string too')
  t.ok(lockstate.isForMain(frame({ type: 'pin-reset', why: 'proof' })))
  for (const [wrong, label] of [
    [frame({ type: 'pin-reset' }), 'no why'],
    [frame({ type: 'pin-reset', why: 'asked' }), 'a why it doesn’t know'],
    [frame({ type: 'pin-reset', why: 'proof', pad: 'x'.repeat(400) }), 'oversized'],
    [b4a.from('{"type":"pin-reset","why":"proof"'), 'cut short']
  ]) {
    t.is(lockstate.pinResetOf(wrong), null, label)
    t.ok(lockstate.isForMain(wrong), `${label}: still kept from the window`)
  }
  // The window's own frames of the PIN reset's flow go to it: the next character differs
  for (const type of ['pin-reset-status', 'pin-reset-request', 'pin-reset-ask']) {
    t.absent(lockstate.isForMain(frame({ type, why: 'proof' })), `${type} goes to the window`)
    t.is(lockstate.pinResetOf(frame({ type, why: 'proof' })), null)
  }
  t.absent(lockstate.isForMain(frame({ why: 'proof', type: 'pin-reset' })), 'not as sent')
  t.absent(lockstate.isForMain(frame({ type: 'identity', state: 'ready' })))
  t.absent(lockstate.isForMain(b4a.alloc(4000)))
  t.absent(lockstate.isForMain(null))
  t.is(lockstate.pinResetOf(null), null)
})

test('the popover is told only that Capy is locked', (t) => {
  const state = {
    me: { name: 'Ana', look: 3 },
    peers: 2,
    connected: true,
    unread: [{ roomId: 'r1', name: 'Design', look: 1, count: 4 }],
    currentRoomId: 'r1',
    currentInvite: 'invite-of-r1',
    dnd: false,
    status: { status: 'busy', until: 0, now: 'busy' },
    privacy: false,
    badge: true,
    keep: true
  }
  t.alike(lockstate.popoverView(state, { locked: true, isMac: true }), {
    locked: true,
    isMac: true
  })
  const open = lockstate.popoverView(state, { locked: false, isMac: false })
  t.is(open.locked, false)
  t.is(open.me.name, 'Ana')
  t.is(open.unread.length, 1)
  t.is(open.hasInvite, true)
  t.absent('currentInvite' in open, 'never the invite itself: main copies it')
  t.is(lockstate.popoverView(null, { locked: false, isMac: true }).hasInvite, false)
})

test('locked: only Open Capy, closing the popover and Quit; the menu’s acting items off', (t) => {
  for (const type of ['open', 'close', 'quit']) t.ok(lockstate.popoverAllowed(type, true), type)
  for (const type of [
    'new-room',
    'open-settings',
    'copy-invite',
    'toggle-dnd',
    'toggle-privacy',
    'set-status',
    'open-status',
    'open-room',
    'anything'
  ]) {
    t.absent(lockstate.popoverAllowed(type, true), `${type} refused while locked`)
    t.ok(lockstate.popoverAllowed(type, false), `${type} works unlocked`)
  }
  t.alike(lockstate.LOCKED_MENU_IDS.slice().sort(), [
    'copy-invite',
    'devtools',
    'new-room',
    'privacy-screen',
    'reload',
    'settings'
  ])
  for (const id of lockstate.LOCKED_MENU_IDS) {
    t.absent(lockstate.menuEnabled(id, true), `${id} off while locked`)
    t.ok(lockstate.menuEnabled(id, false), `${id} on again once unlocked`)
  }
  t.ok(lockstate.menuEnabled('open', true), 'anything else stays')
})

test('no unread count shows while locked: the badge, the tray’s dot and its tooltip', (t) => {
  const state = { unread: [{ count: 3 }, { count: 2 }] }
  t.is(lockstate.unreadShown(state, false), 5)
  t.is(lockstate.unreadShown(state, true), 0)
  t.is(lockstate.unreadShown({}, false), 0)
  t.is(lockstate.unreadShown({ unread: [null, { count: 'x' }] }, false), 0)
  t.is(lockstate.unreadShown(null, false), 0)
})
