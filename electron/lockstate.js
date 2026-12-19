const b4a = require('b4a')

const IDENTITY = '{"type":"identity","state":"'
const PIN_RESET = '{"type":"pin-reset"'
const HEAD = 64
const MAX_PIN_RESET = 256
const SIGNED_IN = ['ready', 'pairing']
const RESETS = ['proof', 'erased']

const LOCKED_MENU_IDS = [
  'new-room',
  'copy-invite',
  'settings',
  'privacy-screen',
  'reload',
  'devtools'
]

const POPOVER_WHILE_LOCKED = ['open', 'close', 'quit']

function menuEnabled(id, locked) {
  return !(locked && LOCKED_MENU_IDS.includes(id))
}

function popoverAllowed(type, locked) {
  return !locked || POPOVER_WHILE_LOCKED.includes(type)
}

function popoverView(state, { locked, isMac }) {
  if (locked) return { locked: true, isMac: !!isMac }
  const { currentInvite, ...rest } = state || {}
  return { ...rest, locked: false, hasInvite: !!currentInvite, isMac: !!isMac }
}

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

function identityOf(data) {
  const head = headOf(data)
  if (!head.startsWith(IDENTITY)) return null
  const end = head.indexOf('"', IDENTITY.length)
  return end > IDENTITY.length ? head.slice(IDENTITY.length, end) : null
}

function isForMain(data) {
  return headOf(data).startsWith(PIN_RESET)
}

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

function createLock() {
  let held = false
  let signedIn = null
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
    spawned() {
      first = true
    },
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
