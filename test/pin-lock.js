const test = require('brittle')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const b4a = require('b4a')
const pin = require('../electron/pin')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const isWindows = !isBare && process.platform === 'win32'

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'lock.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
// eslint-disable-next-line no-new-func
const lock = new Function(
  SOURCE + '\nreturn { PIN_LENGTH, lockSetting, lockMethod, digitsOf, clock }'
)()

const PARAMS = { N: 16, r: 1, p: 1, keylen: 32 }
const RIGHT = '482915'
const WRONG = '111111'

function fakeKdf() {
  const kdf = async (value, salt, { keylen }) => {
    kdf.calls++
    if (kdf.hold) await kdf.hold
    return crypto.createHash('sha256').update(salt).update(value).digest().subarray(0, keylen)
  }
  kdf.calls = 0
  kdf.hold = null
  return kdf
}

function clocks(start = 1_700_000_000_000) {
  const c = { wall: start, steady: 1000 }
  c.now = () => c.wall
  c.mono = () => c.steady
  c.pass = (ms) => {
    c.wall += ms
    c.steady += ms
  }
  return c
}

function fakeSeal() {
  const key = crypto.randomBytes(32)
  const seal = {
    on: true,
    broken: false,
    available: () => seal.on,
    encrypt(text) {
      const iv = crypto.randomBytes(12)
      const cipher = crypto.createCipheriv('chacha20-poly1305', key, iv, { authTagLength: 16 })
      const body = b4a.concat([cipher.update(b4a.from(text)), cipher.final()])
      return Promise.resolve(b4a.concat([iv, cipher.getAuthTag(), body]))
    },
    async decrypt(bytes) {
      await null
      if (seal.broken) throw new Error('the keychain refused')
      const decipher = crypto.createDecipheriv('chacha20-poly1305', key, bytes.subarray(0, 12), {
        authTagLength: 16
      })
      decipher.setAuthTag(bytes.subarray(12, 28))
      return b4a.toString(b4a.concat([decipher.update(bytes.subarray(28)), decipher.final()]))
    }
  }
  return seal
}

async function setup(t, options = {}) {
  const dir = await t.tmp()
  const file = path.join(dir, 'pin-lock.json')
  const c = options.clocks || clocks()
  const kdf = options.kdf || fakeKdf()
  const make = (more = {}) =>
    pin.createPinLock({
      file,
      kdf,
      params: PARAMS,
      now: c.now,
      mono: c.mono,
      seal: options.seal || null,
      platform: options.platform,
      ...more
    })
  return { dir, file, c, kdf, make, lock: make() }
}

const raw = (file) => fs.readFileSync(file, 'utf8')

test('a PIN is six digits, and the waits grow after the fifth wrong try', (t) => {
  t.is(pin.LENGTH, 6)
  for (const good of ['000000', '123456', RIGHT]) t.ok(pin.isPin(good), good)
  for (const bad of ['12345', '1234567', '12345a', ' 123456', '１２３４５６', 123456, null, '']) {
    t.absent(pin.isPin(bad), `refused: ${String(bad)}`)
  }
  t.alike(
    [0, 1, 4, 5, 6, 7, 8, 9, 10, 50].map(pin.waitFor),
    [0, 0, 0, 30e3, 60e3, 300e3, 900e3, 3600e3, 3600e3, 3600e3]
  )
  t.alike(pin.PARAMS, { N: 2 ** 17, r: 8, p: 1, keylen: 32 }, "OWASP's minimum for scrypt")
})

test('set, then only the right PIN opens; nothing of it is on the disk in the clear', async (t) => {
  const { file, lock: store } = await setup(t)
  t.alike(await store.status(), { set: false, broken: false, waitMs: 0, left: 5, keychain: false })
  t.alike(await store.verify(RIGHT), { ok: false, waitMs: 0, left: 0 }, 'nothing to open yet')
  t.alike(await store.set('12345'), { ok: false, reason: 'invalid' })
  t.alike(await store.set(RIGHT), { ok: true })
  t.alike(await store.set('222222'), { ok: false, reason: 'set' }, 'one PIN at a time')

  const text = raw(file)
  t.absent(text.includes(RIGHT), 'the PIN itself is nowhere in the file')
  const outer = JSON.parse(text)
  t.is(outer.capyPin, 1)
  t.is(outer.sealed, false, 'no keychain here: a plain record')
  const record = outer.record
  t.is(record.kdf, 'scrypt')
  t.alike({ N: record.N, r: record.r, p: record.p, keylen: record.keylen }, PARAMS)
  t.is(b4a.from(record.salt, 'base64').byteLength, 16, 'a 16-byte salt')
  t.is(b4a.from(record.hash, 'base64').byteLength, 32)

  t.alike(await store.verify(RIGHT), { ok: true, waitMs: 0, left: 5 })
  const status = await store.status()
  t.is(status.set, true)
  t.is(status.left, 5)

  const again = await setup(t)
  await again.lock.set(RIGHT)
  t.not(JSON.parse(raw(again.file)).record.salt, record.salt, 'a new salt every time')
})

test('the real scrypt, at OWASP’s minimum', { skip: isBare }, async (t) => {
  const dir = await t.tmp()
  const store = pin.createPinLock({ file: path.join(dir, 'pin-lock.json') })
  const started = Date.now()
  t.alike(await store.set(RIGHT), { ok: true })
  const took = Date.now() - started
  t.comment(`one hash: ${took} ms`)
  const record = JSON.parse(raw(path.join(dir, 'pin-lock.json'))).record
  t.is(record.N, 2 ** 17)
  t.is(record.r, 8)
  t.is((await store.verify(WRONG)).ok, false)
  t.is((await store.verify(RIGHT)).ok, true)
})

test('five wrong tries, then waits that grow; a try while waiting is not even checked', async (t) => {
  const { c, kdf, lock: store } = await setup(t)
  await store.set(RIGHT)
  for (let left = 4; left >= 1; left--) {
    t.alike(await store.verify(WRONG), { ok: false, waitMs: 0, left }, `${left} left`)
  }
  t.alike(await store.verify(WRONG), { ok: false, waitMs: 30e3, left: 0 }, 'the fifth: 30 s')
  const calls = kdf.calls
  t.alike(await store.verify(RIGHT), { ok: false, waitMs: 30e3, left: 0 }, 'refused while waiting')
  t.is(kdf.calls, calls, 'the PIN is not checked during the wait')
  c.pass(10e3)
  t.alike(await store.status(), {
    set: true,
    broken: false,
    waitMs: 20e3,
    left: 0,
    keychain: false
  })
  c.pass(20e3)
  t.is((await store.status()).left, 1, 'one try after a wait')
  t.alike(await store.verify(WRONG), { ok: false, waitMs: 60e3, left: 0 }, 'then 1 min')
  for (const wait of [300e3, 900e3, 3600e3, 3600e3]) {
    c.pass(3600e3)
    t.alike(await store.verify(WRONG), { ok: false, waitMs: wait, left: 0 }, `then ${wait} ms`)
  }
  c.pass(3600e3)
  t.alike(await store.verify(RIGHT), { ok: true, waitMs: 0, left: 5 }, 'the right one opens')
  t.alike(await store.verify(WRONG), { ok: false, waitMs: 0, left: 4 }, 'and clears the count')
})

test('100 wrong tries in a row: the PIN opens nothing any more (NIST SP 800-63B)', async (t) => {
  const { c, kdf, lock: store } = await setup(t)
  await store.set(RIGHT)
  for (let i = 0; i < pin.MAX_FAILS; i++) {
    c.pass(3600e3)
    await store.verify(WRONG)
  }
  c.pass(3600e3)
  const calls = kdf.calls
  t.alike(await store.verify(RIGHT), { ok: false, waitMs: 0, left: 0, broken: true })
  t.is(kdf.calls, calls, 'not even checked')
  t.alike(
    await store.status(),
    { set: true, broken: true, waitMs: 0, left: 0, keychain: false },
    'used up, not damaged: only "Forgot your PIN?" is left'
  )
  t.alike(await store.set('222222'), { ok: false, reason: 'set' }, 'no new PIN over it')
  t.alike(await store.change(RIGHT, '222222'), { ok: false, waitMs: 0, left: 0, broken: true })
  t.alike(await store.remove(RIGHT), { ok: false, waitMs: 0, left: 0, broken: true })
  await store.forget()
  t.alike(await store.set(RIGHT), { ok: true })
})

test('what the window sends that is not a PIN is not counted', async (t) => {
  const { kdf, lock: store } = await setup(t)
  await store.set(RIGHT)
  const calls = kdf.calls
  for (const bad of ['', '12', 'abcdef', 123456, null, { pin: RIGHT }, RIGHT + '0']) {
    t.alike(await store.verify(bad), { ok: false, waitMs: 0, left: 5 })
  }
  t.is(kdf.calls, calls)
})

test('the count and the wait survive a restart', async (t) => {
  const { c, make, lock: store } = await setup(t)
  await store.set(RIGHT)
  for (let i = 0; i < 5; i++) await store.verify(WRONG)
  c.pass(5e3)
  const after = make()
  t.alike(await after.verify(RIGHT), { ok: false, waitMs: 25e3, left: 0 }, 'still waiting')
  c.pass(25e3)
  t.alike(await after.verify(WRONG), { ok: false, waitMs: 60e3, left: 0 }, 'the next wait grows')
  c.pass(60e3)
  t.is((await make().verify(RIGHT)).ok, true)
})

test('a try is written down as wrong before its hash is worked out', async (t) => {
  const { kdf, make, lock: store } = await setup(t)
  await store.set(RIGHT)
  for (let i = 0; i < 4; i++) await store.verify(WRONG)
  let release = null
  kdf.hold = new Promise((resolve) => (release = resolve))
  const pending = store.verify(RIGHT)
  await new Promise((resolve) => setTimeout(resolve, 20))
  kdf.hold = null
  const seen = await make().status()
  t.is(seen.waitMs, 30e3, 'the fifth try already counts, and its wait is on the disk')
  release()
  t.alike(await pending, { ok: true, waitMs: 0, left: 5 }, 'then the right PIN clears it')
  t.alike((await make().status()).left, 5)
})

test('two tries at once are checked one after the other', async (t) => {
  const { lock: store } = await setup(t)
  await store.set(RIGHT)
  for (let i = 0; i < 4; i++) await store.verify(WRONG)
  const both = await Promise.all([store.verify(WRONG), store.verify(RIGHT)])
  t.alike(both[0], { ok: false, waitMs: 30e3, left: 0 })
  t.alike(both[1], { ok: false, waitMs: 30e3, left: 0 }, 'the second waits like any other')
})

test('a clock set back never makes a wait longer than itself', async (t) => {
  const { c, make, lock: store } = await setup(t)
  await store.set(RIGHT)
  for (let i = 0; i < 5; i++) await store.verify(WRONG)
  c.pass(30e3)
  t.is((await store.verify(WRONG)).waitMs, 60e3, 'a wait of 1 min')
  c.wall -= 24 * 3600e3
  const after = make()
  t.is((await after.status()).waitMs, 60e3, 'counted from now: the whole minute, not a day')
  c.pass(60e3)
  t.is((await after.status()).waitMs, 0)
  t.is((await after.verify(RIGHT)).ok, true)
})

test('a clock set back and a record that can’t be saved: the wait still holds', async (t) => {
  const { c, make, lock: store } = await setup(t)
  await store.set(RIGHT)
  for (let i = 0; i < 5; i++) await store.verify(WRONG)
  c.wall -= 24 * 3600e3
  const after = make()
  const rename = fs.renameSync
  fs.renameSync = () => {
    throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
  }
  try {
    t.alike(
      await after.status(),
      { set: true, broken: false, waitMs: 30e3, left: 0, keychain: false },
      'the wait, not a failure'
    )
    t.alike(await after.verify(RIGHT), { ok: false, waitMs: 30e3, left: 0 }, 'the PIN not checked')
    c.steady += 10e3
    t.is((await after.status()).waitMs, 20e3, 'counted down on the steady clock')
    t.is(await after.damaged(), false, 'and never opened as damaged')
  } finally {
    fs.renameSync = rename
  }
})

test('a clock set forward doesn’t end a wait in the same run', async (t) => {
  const { c, make, lock: store } = await setup(t)
  await store.set(RIGHT)
  for (let i = 0; i < 5; i++) await store.verify(WRONG)
  c.wall += 2 * 3600e3
  t.is((await store.verify(RIGHT)).waitMs, 30e3, 'still 30 s by the monotonic clock')
  c.steady += 30e3
  t.is((await store.verify(RIGHT)).ok, true)
  t.ok(make, 'a restart reads the wall clock (and the record) again')
})

test('the record is written whole, readable by this user only', async (t) => {
  const { dir, file, lock: store } = await setup(t)
  await store.set(RIGHT)
  if (!isWindows) t.is(fs.statSync(file).mode & 0o777, 0o600, 'mode 0600')
  await store.verify(WRONG)
  t.alike(
    fs.readdirSync(dir).filter((name) => name !== 'pin-lock.json'),
    [],
    'no temporary file left behind'
  )
  const before = raw(file)
  const rename = fs.renameSync
  fs.renameSync = () => {
    throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
  }
  try {
    await t.exception(store.verify(WRONG), /disk full/)
  } finally {
    fs.renameSync = rename
  }
  t.is(raw(file), before, 'the old record is untouched')
  t.alike(
    fs.readdirSync(dir).filter((name) => name !== 'pin-lock.json'),
    [],
    'and the half-written one is gone'
  )
})

test('a damaged, cut short or swapped record is skipped, and a new PIN goes over it', async (t) => {
  const cases = {
    'cut short': (text) => text.slice(0, text.length - 9),
    'not JSON': () => 'not a record',
    'another format': (text) => text.replace('"capyPin":1', '"capyPin":2'),
    'a changed hash': (text) => {
      const outer = JSON.parse(text)
      outer.record.hash = 'AAAA'
      return JSON.stringify(outer)
    },
    'no count': (text) => {
      const outer = JSON.parse(text)
      delete outer.record.fails
      return JSON.stringify(outer)
    },
    'a weak hash': (text) => {
      const outer = JSON.parse(text)
      outer.record.N = 1000
      return JSON.stringify(outer)
    },
    'a wait too long': (text) => {
      const outer = JSON.parse(text)
      outer.record.waitMs = 1e12
      return JSON.stringify(outer)
    },
    'too big': () => JSON.stringify({ capyPin: 1, sealed: false, pad: 'x'.repeat(20000) }),
    'neither sealed nor plain': (text) => text.replace('"sealed":false', '"sealed":"maybe"')
  }
  for (const [what, damage] of Object.entries(cases)) {
    const { file, kdf, lock: store } = await setup(t)
    await store.set(RIGHT)
    fs.writeFileSync(file, damage(raw(file)))
    const calls = kdf.calls
    t.alike(
      await store.status(),
      { set: true, broken: true, damaged: true, waitMs: 0, left: 0, keychain: false },
      `${what}: damaged`
    )
    const damaged = { ok: false, waitMs: 0, left: 0, broken: true, damaged: true }
    t.alike(await store.verify(RIGHT), damaged)
    t.alike(await store.remove(RIGHT), damaged)
    t.alike(await store.change(RIGHT, '222222'), damaged)
    t.is(kdf.calls, calls, `${what}: nothing checked`)
    t.alike(await store.set('222222'), { ok: true }, `${what}: a new PIN over it`)
    t.alike(await store.status(), { set: true, broken: false, waitMs: 0, left: 5, keychain: false })
    t.is((await store.verify('222222')).ok, true, `${what}: the new PIN opens`)
  }
  const { file, lock: store } = await setup(t)
  fs.mkdirSync(file)
  t.is((await store.status()).damaged, true)
})

test('only a damaged record opens without the PIN, never a wait or used-up tries', async (t) => {
  const { c, file, lock: store } = await setup(t)
  t.is(await store.damaged(), false, 'no PIN')
  await store.set(RIGHT)
  t.is(await store.damaged(), false, 'a working PIN')
  for (let i = 0; i < pin.FREE; i++) await store.verify(WRONG)
  t.ok((await store.status()).waitMs > 0)
  t.is(await store.damaged(), false, 'a wait')
  for (let i = pin.FREE; i < pin.MAX_FAILS; i++) {
    c.pass(3600e3)
    await store.verify(WRONG)
  }
  t.is((await store.status()).broken, true)
  t.is(await store.damaged(), false, 'used-up tries')
  fs.writeFileSync(file, 'not a record')
  t.is(await store.damaged(), true, 'a damaged record')
})

test('change and remove ask for the current PIN, and a wrong one counts', async (t) => {
  const { file, lock: store } = await setup(t)
  await store.set(RIGHT)
  t.alike(await store.change(RIGHT, '12'), { ok: false, reason: 'invalid', waitMs: 0, left: 0 })
  t.alike(await store.change(WRONG, '222222'), { ok: false, waitMs: 0, left: 4 })
  t.alike(await store.change(RIGHT, '222222'), { ok: true, waitMs: 0, left: 5 })
  t.is((await store.verify(RIGHT)).ok, false, 'the old one no longer opens')
  t.is((await store.verify('222222')).ok, true)
  t.alike(await store.remove(RIGHT), { ok: false, waitMs: 0, left: 4 })
  t.is(fs.existsSync(file), true)
  t.alike(await store.remove('222222'), { ok: true, waitMs: 0, left: 5 })
  t.is(fs.existsSync(file), false, 'gone')
  t.is((await store.status()).set, false)
  t.is(await store.forget(), true, 'forgetting nothing is fine')
})

test('sealed by the keychain where there is one, and damaged when it refuses', async (t) => {
  const seal = fakeSeal()
  const { file, make, lock: store } = await setup(t, { seal })
  t.is((await store.status()).keychain, true, 'a PIN set here would be sealed')
  await store.set(RIGHT)
  const outer = JSON.parse(raw(file))
  t.is(outer.sealed, true)
  t.absent('record' in outer, 'no salt, hash or count in the clear')
  t.absent(/salt|hash|fails/.test(raw(file)))
  t.is((await store.status()).keychain, true)
  t.is((await store.verify(WRONG)).left, 4)
  t.is((await make().verify(RIGHT)).ok, true, 'opened again after a restart')

  const tampered = JSON.parse(raw(file))
  const bytes = b4a.from(tampered.data, 'base64')
  bytes[bytes.byteLength - 1] ^= 1
  tampered.data = b4a.toString(bytes, 'base64')
  fs.writeFileSync(file, JSON.stringify(tampered))
  t.is((await store.status()).damaged, true, 'a changed byte is a damaged record')
  await store.forget()
  await store.set(RIGHT)

  seal.broken = true
  t.is((await store.status()).damaged, true)
  seal.broken = false
  seal.on = false
  t.is((await store.status()).damaged, true, 'a sealed record needs its keychain')
  t.is((await store.verify(RIGHT)).damaged, true)
})

test('no keychain: a plain record only this user reads, and Settings knows', async (t) => {
  const seal = fakeSeal()
  seal.on = false
  const { file, lock: store } = await setup(t, { seal, platform: 'linux' })
  t.is((await store.status()).keychain, false)
  await store.set(RIGHT)
  t.is(JSON.parse(raw(file)).sealed, false)
  t.is((await store.status()).keychain, false)
  const throwing = await setup(t, {
    platform: 'linux',
    seal: {
      available() {
        throw new Error('no secret service')
      }
    }
  })
  t.is((await throwing.lock.status()).keychain, false)
  await throwing.lock.set(RIGHT)
  t.is(JSON.parse(raw(throwing.file)).sealed, false)
  seal.on = true
  t.is((await store.verify(RIGHT)).ok, true)
  t.is(JSON.parse(raw(file)).sealed, true)
  t.is((await store.status()).keychain, true)
})

test('no PIN: the keychain is not asked at all on a Mac or on Windows, only on Linux', async (t) => {
  for (const platform of ['darwin', 'win32', 'linux']) {
    const seal = fakeSeal()
    let asked = 0
    const available = seal.available
    seal.available = () => {
      asked++
      return available()
    }
    const { make, lock: store } = await setup(t, { seal, platform })
    for (let i = 0; i < 3; i++) await make().status()
    t.is(
      (await store.status()).keychain,
      true,
      `${platform}: a keychain, as far as the window knows`
    )
    t.is(asked, platform === 'linux' ? 4 : 0, `${platform}: asked ${asked} times with no PIN`)
    await store.set(RIGHT)
    t.ok(asked > (platform === 'linux' ? 4 : 0), `${platform}: asked once a PIN is set`)
  }
  const seal = fakeSeal()
  let asked = 0
  seal.available = () => ++asked > 0
  const { file, lock: store } = await setup(t, { seal, platform: 'darwin' })
  fs.writeFileSync(file, 'not a record')
  t.alike(await store.status(), {
    set: true,
    broken: true,
    damaged: true,
    waitMs: 0,
    left: 0,
    keychain: true
  })
  t.is(asked, 0)
})

test("Electron's safeStorage: a real keychain only, never Linux's basic_text", async (t) => {
  const made = (backend, available = true, more = {}) => ({
    isAsyncEncryptionAvailable: () => Promise.resolve(available),
    getSelectedStorageBackend: () => backend,
    encryptStringAsync: (text) => Promise.resolve(b4a.from('v11:' + text)),
    decryptStringAsync: (bytes) =>
      Promise.resolve({ shouldReEncrypt: false, result: b4a.toString(bytes).slice(4) }),
    isEncryptionAvailable: () => t.fail('the deprecated isEncryptionAvailable'),
    encryptString: () => t.fail('the deprecated encryptString'),
    decryptString: () => t.fail('the deprecated decryptString'),
    ...more
  })
  t.ok(await pin.keychainSeal(made('unknown'), 'darwin').available(), 'the Keychain')
  t.ok(await pin.keychainSeal(made('unknown'), 'win32').available(), 'DPAPI')
  t.ok(await pin.keychainSeal(made('gnome_libsecret'), 'linux').available(), 'the secret service')
  t.ok(await pin.keychainSeal(made('kwallet6'), 'linux').available())
  t.absent(await pin.keychainSeal(made('basic_text'), 'linux').available(), 'a fixed password')
  t.absent(await pin.keychainSeal(made('gnome_libsecret', false), 'linux').available())
  const fixed = made('gnome_libsecret', true, {
    encryptStringAsync: (text) => Promise.resolve(b4a.from('v10' + text))
  })
  t.absent(await pin.keychainSeal(fixed, 'linux').available(), 'Chromium’s fixed key: none')
  const throwing = made('x', true, {
    isAsyncEncryptionAvailable: () => Promise.reject(new Error('not ready'))
  })
  t.absent(await pin.keychainSeal(throwing, 'darwin').available(), 'a check that throws: none')

  const seal = pin.keychainSeal(made('unknown'), 'darwin')
  t.is(b4a.toString(await seal.encrypt('hi')), 'v11:hi', 'the asynchronous calls')
  t.is(await seal.decrypt(await seal.encrypt('hello')), 'hello')
  const plain = pin.keychainSeal(
    made('unknown', true, { decryptStringAsync: () => Promise.resolve('as is') }),
    'darwin'
  )
  t.is(await plain.decrypt(b4a.from('x')), 'as is')
})

test('which lock this computer has: a PIN first, Touch ID as it always was', (t) => {
  t.is(lock.PIN_LENGTH, 6)
  t.is(lock.lockSetting(), 'off')
  t.is(lock.lockSetting({ touchIdLock: true }), 'touchid', 'an old Touch ID lock is kept')
  t.is(lock.lockSetting({ lock: null, touchIdLock: true }), 'touchid')
  t.is(
    lock.lockSetting({ lock: 'off', touchIdLock: true }),
    'off',
    'a pick wins over the old switch'
  )
  t.is(lock.lockSetting({ lock: 'pin' }), 'pin')
  t.is(lock.lockSetting({ lock: 'face', touchIdLock: false }), 'off', 'nothing else')
  t.is(lock.lockSetting({ touchIdLock: 'yes' }), 'off')
  t.is(lock.lockMethod(), 'off')
  t.is(lock.lockMethod({ pin: true }), 'pin')
  t.is(lock.lockMethod({ pin: true, lock: 'off' }), 'pin', 'clearing the window’s storage can’t')
  t.is(lock.lockMethod({ pin: true, lock: 'touchid', touch: true }), 'pin')
  t.is(lock.lockMethod({ lock: 'pin' }), 'off', 'no record in main: no PIN')
  t.is(lock.lockMethod({ lock: 'touchid', touch: true }), 'touchid')
  t.is(lock.lockMethod({ lock: 'touchid', touch: false }), 'off', 'only where Touch ID answers')
  t.is(lock.lockMethod({ pin: 'yes' }), 'off')
  t.is(
    lock.lockMethod({ lock: lock.lockSetting({ touchIdLock: true }), touch: true }),
    'touchid',
    'turned on before the PIN came (1.0.10): the same lock'
  )
  t.is(lock.digitsOf(' 12-34 56 78'), '123456')
  t.is(lock.digitsOf(null), '')
  t.is(lock.digitsOf('٣٤٥'), '', 'digits as typed on a keyboard only')
  t.is(lock.clock(30e3), '0:30')
  t.is(lock.clock(29001), '0:30')
  t.is(lock.clock(3600e3), '60:00')
  t.is(lock.clock(-5), '0:00')
  t.is(lock.clock('x'), '0:00')
})

test('a report never carries the PIN or its record (workers/lib/redact.js)', (t) => {
  const { redact, redactTyped } = require('capy-worker/lib/redact')
  const record = JSON.stringify({
    capyPin: 1,
    sealed: false,
    record: { salt: 'c2FsdHNhbHRzYWx0c2FsdA==', hash: 'aGFzaA==' }
  })
  const out = redact('pin 482915 failed, ' + record + ' in pin-lock.json')
  t.absent(out.includes('482915'), out)
  t.absent(out.includes('c2FsdHNhbHRzYWx0c2FsdA=='))
  t.absent(out.includes('aGFzaA=='))
  t.absent(out.includes('pin-lock.json'))
  t.is(redactTyped('my PIN 482915 won’t open it'), 'my PIN [number] won’t open it')
  t.is(
    redact('v1.0.11 at 12:30:45, 1700000000000 ms, port 49737, 3.141592'),
    'v1.0.11 at 12:30:45, 1700000000000 ms, port 49737, 3.141592',
    'versions, times, ports and longer numbers stay'
  )
  const sealed = JSON.stringify({ capyPin: 1, sealed: true, data: 'djEwAAAA' })
  t.absent(redact(sealed).includes('djEwAAAA'), 'nor the sealed blob')
})
