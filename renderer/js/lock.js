export const PIN_LENGTH = 6
const METHODS = ['off', 'touchid', 'pin']

export function lockSetting({ lock = null, touchIdLock = false } = {}) {
  if (METHODS.includes(lock)) return lock
  return touchIdLock === true ? 'touchid' : 'off'
}

export function lockMethod({ pin = false, lock = 'off', touch = false } = {}) {
  if (pin === true) return 'pin'
  if (lock === 'touchid' && touch === true) return 'touchid'
  return 'off'
}

export function digitsOf(text) {
  return String(text ?? '')
    .replace(/[^0-9]/g, '')
    .slice(0, PIN_LENGTH)
}

export function clock(ms) {
  const seconds = Math.max(0, Math.ceil((Number(ms) || 0) / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
