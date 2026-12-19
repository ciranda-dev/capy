// The PIN lock: six digits that lock Capy's window on this computer when it opens and before the recovery
// words show. The PIN never leaves the main process: the window asks app:pin-* (electron/shell.js) and hears
// back only { ok, waitMs, left } and whether one is set. Pure, with no Electron in it: shell.js hands it
// the file, the keychain's seal and the clocks.
//
// It is a lock on Capy's window, not encryption. The files on disk are not encrypted by it, and six digits
// are only 10^6 tries: a slow hash alone can't stop someone who copied the record and tries them all offline. So
//  - the record is sealed with the system keychain where there is a real one (Electron's safeStorage; never
//    Linux's 'basic_text', a fixed key), which binds it to this user's session; elsewhere it is a file only
//    this user may read (mode 0600), and Settings says so;
//  - the hash is scrypt at OWASP's minimum (N=2^17, r=8, p=1, 16-byte salt, 32-byte key; 128 MiB a hash,
//    about 150 ms on an M-series Mac), its parameters kept in the record so they can be raised later,
//    compared with timingSafeEqual;
//  - the tries are counted here, in main, and kept in the record: 5 wrong ones, then a wait that grows
//    (30 s, 1 min, 5 min, 15 min, then 1 h each), far under NIST SP 800-63B's ceiling of 100 failures in a
//    row. A try is written down as wrong before its hash is worked out, so quitting mid-check never gives it
//    back; a right one clears the count. A wait runs on the wall clock, kept across restarts, and on this
//    process's monotonic clock: a clock moved forward doesn't end it, and one moved back counts it from now,
//    never longer than the wait itself;
//  - a record that is damaged, cut short or can't be opened (the keychain refused it) locks: the only way
//    past it is "Forgot your PIN?", a reset only the worker's word allows (another device of the account
//    approved, the 24 words checked out, or a Log out and erase finished; shell.js reads it on the worker's
//    pipe, never from the window). The identity is the words, so it never goes.
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const b4a = require('b4a') // Node's Buffer, and Bare's bytes in the tests
const { keychain } = require('./seal')

const LENGTH = 6
const FORMAT = 1 // the file's own version
const PARAMS = { N: 2 ** 17, r: 8, p: 1, keylen: 32 }
const SALT = 16 // bytes
const FREE = 5 // wrong tries before the first wait
const WAITS = [30e3, 60e3, 5 * 60e3, 15 * 60e3, 60 * 60e3]
// NIST SP 800-63B's ceiling: after 100 wrong tries in a row the PIN opens nothing any more, and
// "Forgot your PIN?" is the way back in (about four days of hourly waits to get there)
const MAX_FAILS = 100
const MAX_FILE = 16 * 1024

const isPin = (value) => typeof value === 'string' && /^[0-9]{6}$/.test(value)

// How long the wait after this many wrong tries is: none before the fifth
function waitFor(fails) {
  if (fails < FREE) return 0
  return WAITS[Math.min(fails - FREE, WAITS.length - 1)]
}

function scrypt(pin, salt, { N, r, p, keylen }) {
  return new Promise((resolve, reject) => {
    // maxmem above the 128·N·r bytes the hash needs, or Node refuses it
    const maxmem = Math.max(32 * 1024 * 1024, 256 * N * r)
    crypto.scrypt(pin, salt, keylen, { N, r, p, maxmem }, (err, key) =>
      err ? reject(err) : resolve(key)
    )
  })
}

const monotonic =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? () => performance.now()
    : () => Date.now()

// file: where the record lives (the user data folder). seal: { available(), encrypt(text),
// decrypt(bytes) } or null, the keychain. platform, kdf, params, now and mono are for the tests
function createPinLock({
  file,
  seal = null,
  platform = globalThis.process?.platform ?? '',
  kdf = scrypt,
  params = PARAMS,
  now = Date.now,
  mono = monotonic
}) {
  let queue = Promise.resolve()
  let anchor = null // { from, at, ms }: the wait as this process's monotonic clock counts it

  // One at a time: two tries at once can't both get past a wait or the count
  const serial = (fn) => {
    const run = queue.then(fn, fn)
    queue = run.catch(() => {})
    return run
  }

  const keychain = async () => {
    try {
      return !!seal && (await seal.available()) === true
    } catch {
      return false
    }
  }

  // What the window is told of the keychain while no record can be read. Asking safeStorage
  // reads its keychain item, and a Mac asks for the login keychain's password when the app's
  // signature changed (an unsigned or new build), so on a Mac and on Windows nothing asks it
  // until a PIN is set, checked or opened: both always have one (the Keychain, DPAPI). Linux may
  // have none ('basic_text'), which Settings and the Set a PIN dialog say, so there it is asked
  const keychainHint = () => (platform === 'linux' ? keychain() : !!seal)

  // { state: 'none' } | { state: 'set', record } | { state: 'broken' }
  async function load() {
    let text = null
    try {
      const stat = fs.statSync(file)
      if (!stat.isFile() || stat.size > MAX_FILE) return { state: 'broken' }
      text = fs.readFileSync(file, 'utf8')
    } catch (err) {
      return err && err.code === 'ENOENT' ? { state: 'none' } : { state: 'broken' }
    }
    let outer = null
    try {
      outer = JSON.parse(text)
    } catch {
      return { state: 'broken' }
    }
    if (!outer || typeof outer !== 'object' || outer.capyPin !== FORMAT) return { state: 'broken' }
    let record = null
    if (outer.sealed === true) {
      if (typeof outer.data !== 'string' || !(await keychain())) return { state: 'broken' }
      try {
        record = JSON.parse(await seal.decrypt(b4a.from(outer.data, 'base64')))
      } catch {
        return { state: 'broken' } // a keychain reset, another user's seal, a changed byte
      }
    } else if (outer.sealed === false) {
      record = outer.record
    }
    return valid(record)
      ? { state: 'set', record, sealed: outer.sealed === true }
      : { state: 'broken' }
  }

  // The record as written: every field there, of its type, in its range
  function valid(record) {
    if (!record || typeof record !== 'object' || record.v !== 1 || record.kdf !== 'scrypt') {
      return false
    }
    const { N, r, p, keylen, salt, hash, fails, waitFrom, waitMs } = record
    const int = (value, min, max) => Number.isInteger(value) && value >= min && value <= max
    if (!int(N, 2, 2 ** 22) || (N & (N - 1)) !== 0 || !int(r, 1, 32) || !int(p, 1, 16)) {
      return false
    }
    if (!int(keylen, 16, 64) || typeof salt !== 'string' || typeof hash !== 'string') return false
    if (b4a.from(salt, 'base64').byteLength !== SALT) return false
    if (b4a.from(hash, 'base64').byteLength !== keylen) return false
    if (!int(fails, 0, 1e9) || !int(waitMs, 0, WAITS[WAITS.length - 1])) return false
    return Number.isFinite(waitFrom) && waitFrom >= 0
  }

  // Written whole or not at all: a file of its own, synced, then renamed over the old one
  async function write(record) {
    const outer = (await keychain())
      ? {
          capyPin: FORMAT,
          sealed: true,
          data: b4a.toString(b4a.from(await seal.encrypt(JSON.stringify(record))), 'base64')
        }
      : { capyPin: FORMAT, sealed: false, record }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const temp = file + '.' + b4a.toString(crypto.randomBytes(6), 'hex') + '.tmp'
    try {
      const fd = fs.openSync(temp, 'w', 0o600)
      try {
        fs.writeSync(fd, JSON.stringify(outer))
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
      fs.chmodSync(temp, 0o600) // whatever the umask made of it
      fs.renameSync(temp, file)
    } catch (err) {
      try {
        fs.unlinkSync(temp)
      } catch {}
      throw err
    }
  }

  // What is left of the record's wait, by both clocks; a clock set back restarts it from now
  async function waitLeft(record) {
    if (!record.waitMs) {
      anchor = null
      return 0
    }
    const elapsed = now() - record.waitFrom
    if (elapsed < 0) {
      record.waitFrom = now()
      await write(record)
      anchor = null
      return waitLeft(record)
    }
    const wall = Math.max(0, record.waitMs - elapsed)
    if (!anchor || anchor.from !== record.waitFrom) {
      anchor = { from: record.waitFrom, at: mono(), ms: wall }
    }
    const steady = Math.max(0, anchor.ms - (mono() - anchor.at))
    return Math.min(record.waitMs, Math.max(wall, steady))
  }

  const leftOf = (record, wait) => (wait > 0 ? 0 : record.fails < FREE ? FREE - record.fails : 1)

  async function hashOf(pin, record) {
    const { N, r, p, keylen } = record
    return b4a.from(await kdf(pin, b4a.from(record.salt, 'base64'), { N, r, p, keylen }))
  }

  async function fresh(pin) {
    const salt = crypto.randomBytes(SALT)
    const record = { v: 1, kdf: 'scrypt', ...params, salt: b4a.toString(salt, 'base64') }
    const hash = b4a.from(await kdf(pin, salt, params))
    return { ...record, hash: b4a.toString(hash, 'base64'), fails: 0, waitFrom: 0, waitMs: 0 }
  }

  // The check itself, inside the queue. Wrong first, on disk, then the hash
  async function check(pin) {
    const loaded = await load()
    if (loaded.state === 'none') return { ok: false, set: false, waitMs: 0, left: 0 }
    if (loaded.state === 'broken') return { ok: false, broken: true, waitMs: 0, left: 0 }
    const { record } = loaded
    if (record.fails >= MAX_FAILS) return { ok: false, broken: true, waitMs: 0, left: 0 }
    const wait = await waitLeft(record)
    if (wait > 0) return { ok: false, waitMs: wait, left: 0 }
    if (!isPin(pin)) return { ok: false, waitMs: 0, left: leftOf(record, 0) }
    const counted = { ...record, fails: record.fails + 1 }
    const next = waitFor(counted.fails)
    counted.waitMs = next
    counted.waitFrom = next ? now() : 0
    await write(counted)
    const hash = await hashOf(pin, record)
    const expected = b4a.from(record.hash, 'base64')
    if (hash.byteLength === expected.byteLength && crypto.timingSafeEqual(hash, expected)) {
      const cleared = { ...record, fails: 0, waitFrom: 0, waitMs: 0 }
      await write(cleared)
      anchor = null
      return { ok: true, waitMs: 0, left: FREE, record: cleared }
    }
    anchor = null
    return { ok: false, waitMs: await waitLeft(counted), left: leftOf(counted, next) }
  }

  // What the window may know: whether a PIN is set, a wait and the tries left, and whether the
  // keychain keeps the record (or could, for one about to be set)
  const verdict = ({ ok, waitMs, left, broken }) =>
    broken ? { ok: false, waitMs: 0, left: 0, broken: true } : { ok, waitMs, left }

  return {
    status: () =>
      serial(async () => {
        const loaded = await load()
        if (loaded.state === 'none') {
          return {
            set: false,
            broken: false,
            waitMs: 0,
            left: FREE,
            keychain: await keychainHint()
          }
        }
        if (loaded.state === 'broken' || loaded.record.fails >= MAX_FAILS) {
          return { set: true, broken: true, waitMs: 0, left: 0, keychain: await keychainHint() }
        }
        const wait = await waitLeft(loaded.record)
        return {
          set: true,
          broken: false,
          waitMs: wait,
          left: leftOf(loaded.record, wait),
          keychain: loaded.sealed
        }
      }),
    // A new PIN, only where none is set (a damaged one is replaced only by forget)
    set: (pin) =>
      serial(async () => {
        if (!isPin(pin)) return { ok: false, reason: 'invalid' }
        if ((await load()).state !== 'none') return { ok: false, reason: 'set' }
        await write(await fresh(pin))
        return { ok: true }
      }),
    verify: (pin) => serial(async () => verdict(await check(pin))),
    change: (current, next) =>
      serial(async () => {
        if (!isPin(next)) return { ok: false, reason: 'invalid', waitMs: 0, left: 0 }
        const result = await check(current)
        if (!result.ok) return verdict(result)
        await write(await fresh(next))
        return { ok: true, waitMs: 0, left: FREE }
      }),
    remove: (current) =>
      serial(async () => {
        const result = await check(current)
        if (!result.ok) return verdict(result)
        unlink(file)
        anchor = null
        return { ok: true, waitMs: 0, left: FREE }
      }),
    // "Forgot your PIN?": the record goes once the worker vouches for a reset (a proof, or a
    // finished Log out and erase); shell.js calls it on that word alone
    forget: () =>
      serial(() => {
        unlink(file)
        anchor = null
        return true
      })
  }
}

// The keychain's seal from Electron's safeStorage, the one electron/seal.js gives a secure room's file: a
// real keychain only, since Linux's 'basic_text' is a fixed password Chromium ships, so a record "sealed"
// with it is no better than a plain one. On Windows DPAPI keeps it from the other users of the computer,
// not from other apps of the same user; on a Mac the Keychain keeps it from other apps too. Asynchronous
// calls only.
function keychainSeal(safeStorage, platform = globalThis.process?.platform ?? '') {
  return keychain(safeStorage, platform)
}

function unlink(file) {
  try {
    fs.unlinkSync(file)
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
}

module.exports = {
  LENGTH,
  FREE,
  WAITS,
  MAX_FAILS,
  PARAMS,
  isPin,
  waitFor,
  createPinLock,
  keychainSeal
}
