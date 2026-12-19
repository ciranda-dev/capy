// While Capy is locked: what main lets work and show outside the window's lock screen,
// and the two frames of the main worker that move main's lock. Pure, no Electron
// (test/lock-state.js): electron/shell.js holds the lock and applies it to the menu-bar popover,
// the tray's menu, the app menu, the Dock badge and the commands, and electron/main.js hands it
// the main worker's frames.
//
// The lock that counts is main's own lock (a PIN or Touch ID not answered yet) while someone is
// signed in: with nobody signed in there is nothing to keep. Main hears who is signed in from the
// worker, never from the window:
//  - { type: 'identity', state } is what the worker says of who uses this computer ('none',
//    'ready', 'pairing', 'linking', a device waiting for another to let it in).
//    'ready' and 'pairing' are someone signed in (the 24 words were typed for 'pairing'). A
//    sign-in during this worker's life opens main's lock, since the words or another device's
//    Accept open more than the PIN does. The first frame of a worker (a launch, a worker started
//    again) only says how things are: it opens nothing.
//  - { type: 'pin-reset', why } is the worker's word that the PIN may go: 'proof' (another
//    device of the account approved, or the 24 words checked out in the worker) or 'erased' (a
//    Log out and erase finished). Main alone reads it: the window never sees one, and a window
//    can't write one to the worker either (electron/main.js, MAIN_ONLY)
const b4a = require('b4a') // Node's Buffer in main, and Bare's bytes in the tests

const IDENTITY = '{"type":"identity","state":"'
const PIN_RESET = '{"type":"pin-reset"'
const HEAD = 64 // bytes looked at: every state's name fits, a profile photo after it is never read
const MAX_PIN_RESET = 256
const SIGNED_IN = ['ready', 'pairing']
const RESETS = ['proof', 'erased']

// The app menu's items that act on rooms, invites, settings, status, the privacy screen or what
// the page holds: disabled while locked (their accelerators go with them) and refused in their
// handlers. Quit, Hide, Minimize, the Window menu, About, Open Capy and the Edit menu stay (Cut,
// Copy and Paste act only in the field that has the keyboard: the PIN's boxes)
const LOCKED_MENU_IDS = [
  'new-room',
  'copy-invite',
  'settings',
  'privacy-screen',
  'reload',
  'devtools'
]

// The popover's commands that still work while locked: raise the window, whose lock screen is
// up; close the popover; quit. Status, Do not disturb and the privacy screen change what the
// person shares, so locked means they can't change
const POPOVER_WHILE_LOCKED = ['open', 'close', 'quit']

function menuEnabled(id, locked) {
  return !(locked && LOCKED_MENU_IDS.includes(id))
}

function popoverAllowed(type, locked) {
  return !locked || POPOVER_WHILE_LOCKED.includes(type)
}

// What the popover is told. While locked only that it is: nothing of the person (name, picture's
// colour), their rooms, unread counts, who is online, their status, Do not disturb or the
// privacy screen. Never the invite itself, locked or not: main copies it
function popoverView(state, { locked, isMac }) {
  if (locked) return { locked: true, isMac: !!isMac }
  const { currentInvite, ...rest } = state || {}
  return { ...rest, locked: false, hasInvite: !!currentInvite, isMac: !!isMac }
}

// The unread count the Dock's badge, the tray's dot and its tooltip may show: none while locked
function unreadShown(state, locked) {
  if (locked) return 0
  const rooms = Array.isArray(state?.unread) ? state.unread : []
  return rooms.reduce((sum, room) => sum + (Number(room?.count) || 0), 0)
}

function headOf(data) {
  if (typeof data === 'string') return data.slice(0, HEAD)
  if (!data || typeof data.subarray !== 'function') return ''
  return b4a.toString(data.subarray(0, HEAD))
}

// The state an identity frame says ('none', 'ready', …), or null for any other frame. Only the
// frame's first bytes are read, and nothing of it is kept or logged
function identityOf(data) {
  const head = headOf(data)
  if (!head.startsWith(IDENTITY)) return null
  const end = head.indexOf('"', IDENTITY.length)
  return end > IDENTITY.length ? head.slice(IDENTITY.length, end) : null
}

// A frame for main alone: the window never sees a PIN reset (a `pin-reset-…` frame of the
// window's own, which the next character tells apart, still goes to it)
function isForMain(data) {
  return headOf(data).startsWith(PIN_RESET)
}

// Why the worker says the PIN may go ('proof' or 'erased'), or null for any other frame or one
// that isn't exactly that
function pinResetOf(data) {
  if (!isForMain(data) || data.length > MAX_PIN_RESET) return null
  let message = null
  try {
    message = JSON.parse(typeof data === 'string' ? data : b4a.toString(data))
  } catch {
    return null
  }
  if (!message || message.type !== 'pin-reset' || !RESETS.includes(message.why)) return null
  return message.why
}

// Main's lock and who is signed in. `locked` is the lock that counts (held while someone is, or
// may be, signed in); `held` is main's own, which a sign-in or an unlock lets go
function createLock() {
  let held = false
  let signedIn = null // null: no worker has said yet, which counts as signed in
  let first = true

  return {
    get locked() {
      return held && signedIn !== false
    },
    get held() {
      return held
    },
    get signedIn() {
      return signedIn !== false
    },
    lock() {
      held = true
    },
    unlock() {
      held = false
    },
    // A main worker was started (a launch, a crash's restart, Try again): what it says first
    // opens nothing
    spawned() {
      first = true
    },
    // An identity frame's state: true when it opens the lock (a sign-in during this worker's life)
    identity(state) {
      const now = SIGNED_IN.includes(state)
      const opens = !first && signedIn === false && now && held
      first = false
      signedIn = now
      if (opens) held = false
      return opens
    }
  }
}

module.exports = {
  LOCKED_MENU_IDS,
  POPOVER_WHILE_LOCKED,
  menuEnabled,
  popoverAllowed,
  popoverView,
  unreadShown,
  identityOf,
  isForMain,
  pinResetOf,
  createLock
}
