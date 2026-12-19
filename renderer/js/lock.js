// Which lock this computer has: Off, Touch ID or a PIN. The PIN's record lives in the main process
// (electron/pin.js), so a PIN that is set (or a record that can't be read) locks whatever this window's settings say,
// and clearing the window's storage can't turn it off. Touch ID is the `lock` setting, read from `touchIdLock` for
// someone who turned it on before the PIN came, and it locks only where Touch ID answers (canPromptTouchID). Pure, no
// imports (test/pin-lock.js)
export const PIN_LENGTH = 6
const METHODS = ['off', 'touchid', 'pin']

// The setting as kept: `lock` once picked, else the older Touch ID switch
export function lockSetting({ lock = null, touchIdLock = false } = {}) {
  if (METHODS.includes(lock)) return lock
  return touchIdLock === true ? 'touchid' : 'off'
}

// The lock that applies: a PIN that main keeps first, then Touch ID where it answers
export function lockMethod({ pin = false, lock = 'off', touch = false } = {}) {
  if (pin === true) return 'pin'
  if (lock === 'touchid' && touch === true) return 'touchid'
  return 'off'
}

// What a PIN field keeps of what was typed or pasted: digits only, six at most
export function digitsOf(text) {
  return String(text ?? '')
    .replace(/[^0-9]/g, '')
    .slice(0, PIN_LENGTH)
}

// A wait as the lock screen counts it down: m:ss, a second that has started counting as one
export function clock(ms) {
  const seconds = Math.max(0, Math.ceil((Number(ms) || 0) / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
