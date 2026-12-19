const test = require('brittle')
const fs = require('fs')
const path = require('path')
const b4a = require('b4a')
const { sealAnswer, canSeal, keychain } = require('../electron/seal')

function fakeSafeStorage({ available = true, backend = 'gnome_libsecret', tag = 'v11' } = {}) {
  const storage = { key: 7, available, backend, tag, throws: false }
  const flip = (bytes) => b4a.from(Uint8Array.from(bytes, (byte) => byte ^ storage.key))
  storage.isAsyncEncryptionAvailable = async () => {
    await null
    if (storage.throws) throw new Error('no secret service')
    return storage.available
  }
  storage.getSelectedStorageBackend = () => storage.backend
  storage.encryptStringAsync = (text) =>
    Promise.resolve(b4a.concat([b4a.from(storage.tag), flip(b4a.from('capy:' + text))]))
  storage.decryptStringAsync = async (bytes) => {
    await null
    const text = b4a.toString(flip(bytes.subarray(3)))
    if (!text.startsWith('capy:')) throw new Error('Error while decrypting the ciphertext')
    return { shouldReEncrypt: false, result: text.slice(5) }
  }
  return storage
}

test('should seal and open with a real keychain, on every system', async (t) => {
  for (const platform of ['darwin', 'win32', 'linux']) {
    const storage = fakeSafeStorage({ tag: platform === 'linux' ? 'v11' : 'v10' })
    t.ok(await canSeal(storage, platform), platform)
    const sealed = await sealAnswer({ op: 'seal', text: 'orbit maple velvet' }, storage, platform)
    t.is(sealed.ok, true)
    t.absent(b4a.toString(b4a.from(sealed.sealed, 'base64')).includes('maple'), 'nothing plain')
    t.alike(await sealAnswer({ op: 'open', sealed: sealed.sealed }, storage, platform), {
      ok: true,
      text: 'orbit maple velvet'
    })
  }
  const storage = fakeSafeStorage()
  t.ok(await canSeal(storage))
  t.is((await sealAnswer({ op: 'seal', text: 'words' }, storage)).ok, true)
  const bare = fakeSafeStorage()
  const open = bare.decryptStringAsync
  bare.decryptStringAsync = async (bytes) => (await open(bytes)).result
  const { sealed } = await sealAnswer({ op: 'seal', text: 'as is' }, bare, 'darwin')
  t.alike(await sealAnswer({ op: 'open', sealed }, bare, 'darwin'), { ok: true, text: 'as is' })
})

test('should never seal with Linux’s fixed password, whatever the backend says', async (t) => {
  const fixed = fakeSafeStorage({ backend: 'gnome_libsecret', tag: 'v10' })
  t.absent(await canSeal(fixed, 'linux'), 'no keychain')
  t.alike(await sealAnswer({ op: 'seal', text: 'words' }, fixed, 'linux'), {
    ok: false,
    reason: 'unavailable'
  })
  t.ok(await canSeal(fixed, 'darwin'))
  t.ok(await canSeal(fixed, 'win32'))
  const turning = fakeSafeStorage()
  const seal = keychain(turning, 'linux')
  t.ok(await seal.available())
  turning.tag = 'v10'
  await t.exception(seal.encrypt('words'), /no keychain/)
})

test('should call none of safeStorage’s synchronous calls', async (t) => {
  const storage = fakeSafeStorage()
  for (const name of ['isEncryptionAvailable', 'encryptString', 'decryptString']) {
    storage[name] = () => t.fail(name + ' is deprecated in Electron 45')
  }
  for (const platform of ['darwin', 'win32', 'linux']) {
    const { sealed } = await sealAnswer({ op: 'seal', text: 'w' }, storage, platform)
    t.is((await sealAnswer({ op: 'open', sealed }, storage, platform)).text, 'w')
  }
})

test('should say unavailable where there is no real keychain', async (t) => {
  const plain = fakeSafeStorage({ backend: 'basic_text', tag: 'v10' })
  t.absent(await canSeal(plain, 'linux'), 'Linux’s basic_text is a fixed key')
  t.alike(await sealAnswer({ op: 'seal', text: 'words' }, plain, 'linux'), {
    ok: false,
    reason: 'unavailable'
  })
  t.alike(await sealAnswer({ op: 'open', sealed: 'c2VhbGVk' }, plain, 'linux'), {
    ok: false,
    reason: 'unavailable'
  })
  t.ok(await canSeal(plain, 'darwin'), 'a backend only Linux has')
  const none = fakeSafeStorage({ available: false })
  t.alike((await sealAnswer({ op: 'seal', text: 'words' }, none, 'darwin')).reason, 'unavailable')
  const throwing = fakeSafeStorage()
  throwing.throws = true
  t.absent(await canSeal(throwing, 'darwin'), 'a check that throws is no keychain')
  t.absent(await canSeal(null, 'darwin'))
  t.alike(
    (await sealAnswer({ op: 'seal', text: 'words' }, undefined, 'darwin')).reason,
    'unavailable'
  )
  const refusing = fakeSafeStorage()
  refusing.encryptStringAsync = () => Promise.reject(new Error('no secret service'))
  t.absent(await canSeal(refusing, 'linux'))
})

test('should say failed for a seal it can’t open, or a request it can’t read', async (t) => {
  const storage = fakeSafeStorage()
  const { sealed } = await sealAnswer({ op: 'seal', text: 'words' }, storage, 'darwin')
  const other = fakeSafeStorage()
  other.key = 9
  t.alike(await sealAnswer({ op: 'open', sealed }, other, 'darwin'), {
    ok: false,
    reason: 'failed'
  })
  t.alike(await sealAnswer({ op: 'seal', text: 42 }, storage, 'darwin'), {
    ok: false,
    reason: 'failed'
  })
  t.alike((await sealAnswer({ op: 'open', sealed: null }, storage, 'darwin')).reason, 'failed')
  t.alike((await sealAnswer({ op: 'erase' }, storage, 'darwin')).reason, 'failed')
  t.alike((await sealAnswer(undefined, storage, 'darwin')).reason, 'failed')
})

function wordsHere(dir, storage, platform) {
  const { Sealer } = require('capy-worker/lib/seal')
  const { WordsFile } = require('capy-worker/lib/words')
  const sealer = new Sealer((request) => {
    sealAnswer(request, storage, platform).then((answer) =>
      sealer.answer({ type: 'sealed', ref: request.ref, ...answer })
    )
  })
  return new WordsFile(dir, { sealer, seal: true })
}

const WORDS = Array.from({ length: 24 }, (_, i) => 'word' + String.fromCharCode(97 + i)).join(' ')

test('should keep the words sealed on a computer with a keychain (1.0.15)', async (t) => {
  const dir = await t.tmp()
  const plain = path.join(dir, 'identity-mnemonic.txt')
  const sealedFile = path.join(dir, 'identity-mnemonic.sealed')
  const storage = fakeSafeStorage()
  fs.writeFileSync(plain, WORDS, { mode: 0o600 })
  const words = wordsHere(dir, storage, 'darwin')
  t.is(await words.read(), WORDS)
  t.absent(fs.existsSync(plain), 'the plain file is gone from the disk')
  t.ok(fs.existsSync(sealedFile))
  t.absent(fs.readFileSync(sealedFile, 'utf8').includes('worda'), 'no word in the sealed file')
  t.is(words.sealed, true)
  t.is(await wordsHere(dir, storage, 'darwin').read(), WORDS)
  const elsewhere = fakeSafeStorage()
  elsewhere.key = 9
  const copied = wordsHere(dir, elsewhere, 'darwin')
  t.is(await copied.read(), null, 'a copied file opens nothing')
  t.is(copied.locked, true)
  const failing = fakeSafeStorage()
  failing.encryptStringAsync = () => Promise.reject(new Error('User interaction is not allowed.'))
  await t.exception(wordsHere(dir, failing, 'darwin').write(WORDS), /couldn’t seal your words/)
  t.absent(fs.existsSync(plain))
})

test('should keep the plain file on Linux’s basic_text, where there is no keychain', async (t) => {
  const dir = await t.tmp()
  const plain = path.join(dir, 'identity-mnemonic.txt')
  const words = wordsHere(dir, fakeSafeStorage({ backend: 'basic_text', tag: 'v10' }), 'linux')
  await words.write(WORDS)
  t.is(fs.readFileSync(plain, 'utf8'), WORDS)
  t.is(words.sealed, false, 'Settings says the words are in a plain file')
  t.absent(fs.existsSync(path.join(dir, 'identity-mnemonic.sealed')))
  t.is(await words.read(), WORDS, 'and it stays where it is')
  t.ok(fs.existsSync(plain))
})
