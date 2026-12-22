const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const b4a = require('b4a')
const { keychain } = require('./seal')

const LENGTH = 6
const FORMAT = 1
const PARAMS = { N: 2 ** 17, r: 8, p: 1, keylen: 32 }
const SALT = 16
const FREE = 5
const WAITS = [30e3, 60e3, 5 * 60e3, 15 * 60e3, 60 * 60e3]
const MAX_FAILS = 100
const MAX_FILE = 16 * 1024

const isPin = (value) => typeof value === 'string' && /^[0-9]{6}$/.test(value)

function waitFor(fails) {
  if (fails < FREE) return 0
  return WAITS[Math.min(fails - FREE, WAITS.length - 1)]
}

function scrypt(pin, salt, { N, r, p, keylen }) {
  return new Promise((resolve, reject) => {
    const maxmem = Math.max(32 * 1024 * 1024, 256 * N * r)
    crypto.scrypt(pin, salt, keylen, { N, r, p, maxmem }, (err, key) =>
      err ? reject(err) : resolve(key)
    )
  })
}

function createPinLock({
  file,
  seal = null,
  platform = globalThis.process?.platform ?? '',
  kdf = scrypt,
  params = PARAMS,
  now = Date.now,
  mono = () => performance.now()
}) {
  let queue = Promise.resolve()
  let anchor = null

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

  const keychainHint = () => (platform === 'linux' ? keychain() : !!seal)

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
        return { state: 'broken' }
      }
    } else if (outer.sealed === false) {
      record = outer.record
    }
    return valid(record)
      ? { state: 'set', record, sealed: outer.sealed === true }
      : { state: 'broken' }
  }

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
      fs.chmodSync(temp, 0o600)
      fs.renameSync(temp, file)
    } catch (err) {
      try {
        fs.unlinkSync(temp)
      } catch {}
      throw err
    }
  }

  async function waitLeft(record) {
    if (!record.waitMs) {
      anchor = null
      return 0
    }
    const elapsed = now() - record.waitFrom
    if (elapsed < 0) {
      const from = record.waitFrom
      record.waitFrom = now()
      try {
        await write(record)
        anchor = null
        return waitLeft(record)
      } catch {
        // not saved: the whole wait still holds, counted down on the steady clock
        record.waitFrom = from
        if (!anchor || anchor.from !== from) anchor = { from, at: mono(), ms: record.waitMs }
        return Math.max(0, anchor.ms - (mono() - anchor.at))
      }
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

  async function check(pin) {
    const loaded = await load()
    if (loaded.state === 'none') return { ok: false, set: false, waitMs: 0, left: 0 }
    if (loaded.state === 'broken') {
      return { ok: false, broken: true, damaged: true, waitMs: 0, left: 0 }
    }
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

  const verdict = ({ ok, waitMs, left, broken, damaged }) => {
    if (damaged) return { ok: false, waitMs: 0, left: 0, broken: true, damaged: true }
    return broken ? { ok: false, waitMs: 0, left: 0, broken: true } : { ok, waitMs, left }
  }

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
        if (loaded.state === 'broken') {
          const keychain = await keychainHint()
          return { set: true, broken: true, damaged: true, waitMs: 0, left: 0, keychain }
        }
        if (loaded.record.fails >= MAX_FAILS) {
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
    set: (pin) =>
      serial(async () => {
        if (!isPin(pin)) return { ok: false, reason: 'invalid' }
        if ((await load()).state === 'set') return { ok: false, reason: 'set' }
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
    damaged: () => serial(async () => (await load()).state === 'broken'),
    forget: () =>
      serial(() => {
        unlink(file)
        anchor = null
        return true
      })
  }
}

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
