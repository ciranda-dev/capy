const b4a = require('b4a')

const PLATFORM = globalThis.process?.platform ?? ''
const UNAVAILABLE = { ok: false, reason: 'unavailable' }
const FAILED = { ok: false, reason: 'failed' }
const FIXED = 'v10'

async function sealAnswer({ op, text, sealed } = {}, safeStorage, platform = PLATFORM) {
  const seal = keychain(safeStorage, platform)
  if (!(await seal.available())) return UNAVAILABLE
  try {
    if (op === 'seal' && typeof text === 'string') {
      return { ok: true, sealed: b4a.toString(await seal.encrypt(text), 'base64') }
    }
    if (op === 'open' && typeof sealed === 'string') {
      return { ok: true, text: await seal.decrypt(b4a.from(sealed, 'base64')) }
    }
  } catch {
    return FAILED
  }
  return FAILED
}

function canSeal(safeStorage, platform = PLATFORM) {
  return keychain(safeStorage, platform).available()
}

// async safeStorage calls only: Electron 45 deprecates the synchronous ones and 46 removes them
function keychain(safeStorage, platform = PLATFORM) {
  return {
    async available() {
      try {
        if (!safeStorage || !(await safeStorage.isAsyncEncryptionAvailable())) return false
        if (platform !== 'linux') return true
        if (safeStorage.getSelectedStorageBackend() === 'basic_text') return false
        return !isFixed(await safeStorage.encryptStringAsync(''))
      } catch {
        return false
      }
    },
    async encrypt(text) {
      const bytes = b4a.from(await safeStorage.encryptStringAsync(text))
      if (platform === 'linux' && isFixed(bytes)) throw new Error('no keychain')
      return bytes
    },
    async decrypt(bytes) {
      const out = await safeStorage.decryptStringAsync(b4a.from(bytes))
      return typeof out === 'string' ? out : out.result
    }
  }
}

function isFixed(bytes) {
  return !!bytes && bytes.byteLength >= 3 && b4a.toString(b4a.from(bytes).subarray(0, 3)) === FIXED
}

module.exports = { sealAnswer, canSeal, keychain }
