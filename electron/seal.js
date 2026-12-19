// Answers the main worker's requests to seal or open one of its files with the system's keychain: Electron's safeStorage (the Keychain on a Mac, DPAPI on
// Windows, the secret service on Linux) seals the text the worker sends, or opens a seal ({ op: 'seal', text } or { op: 'open', sealed }, base64).
// Where it has no real keychain (Linux's 'basic_text', a fixed key Chromium ships) the answer is 'unavailable': the worker then keeps its file plain,
// readable by this user only. Pure, no Electron (test/seal.js). Nothing here logs what it seals or opens.
const b4a = require('b4a') // Node's Buffer, and Bare's bytes in the tests

const PLATFORM = globalThis.process?.platform ?? ''
const UNAVAILABLE = { ok: false, reason: 'unavailable' }
const FAILED = { ok: false, reason: 'failed' } // a keychain reset, another user's seal, a changed byte
// Linux's seal with the fixed password: os_crypt_async's PosixKeyProvider, its "v10", which Chromium
// falls back to when no secret service answers (the secret service's own is "v11")
const FIXED = 'v10'

// { ok: true, sealed } | { ok: true, text } | { ok: false, reason: 'unavailable' | 'failed' }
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

// Electron's safeStorage through its asynchronous calls alone (Electron 45 deprecates the synchronous ones and 46 removes them).
// Either kind opens what the other sealed, so a file sealed here still opens in the previous app version if it is swapped back.
// available(): a real keychain only, never Linux's fixed password. The keychain's own checks can throw or refuse too (before the app is ready,
// a desktop with no secret service): that is no keychain. On Linux the seal itself says which key it took, so an empty one is made to see it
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
      return typeof out === 'string' ? out : out.result // { shouldReEncrypt, result }
    }
  }
}

function isFixed(bytes) {
  return !!bytes && bytes.byteLength >= 3 && b4a.toString(b4a.from(bytes).subarray(0, 3)) === FIXED
}

module.exports = { sealAnswer, canSeal, keychain }
