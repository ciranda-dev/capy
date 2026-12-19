// the maker's AppImage runtime dlopen()s libfuse.so.2, which Ubuntu 22.04 and later don't install

function pinned() {
  const entry = require('./notices/fixed.json').linux.find((one) => one.id === 'appimage-runtime')
  return { version: entry.version, files: entry.downloads }
}

const SQUASHFS = [0x68, 0x73, 0x71, 0x73]
const TYPE2 = [0x41, 0x49, 0x02]

function elfSize(bytes) {
  if (bytes.length < 64 || bytes[0] !== 0x7f || bytes[1] !== 0x45 || bytes[2] !== 0x4c) {
    throw new Error('not an ELF file')
  }
  if (bytes[3] !== 0x46 || bytes[4] !== 2 || bytes[5] !== 1) {
    throw new Error('not a 64-bit little-endian ELF')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const shoff = Number(view.getBigUint64(0x28, true))
  const shentsize = view.getUint16(0x3a, true)
  const shnum = view.getUint16(0x3c, true)
  if (shnum === 0 || shentsize < 64) throw new Error('an ELF with no section headers')
  const tableEnd = shoff + shentsize * shnum
  const last = shoff + shentsize * (shnum - 1)
  if (tableEnd > bytes.length) throw new Error('the ELF section headers run past the file')
  const sectionEnd =
    Number(view.getBigUint64(last + 0x18, true)) + Number(view.getBigUint64(last + 0x20, true))
  return Math.max(tableEnd, sectionEnd)
}

function startsWith(bytes, at, magic) {
  return magic.every((byte, i) => bytes[at + i] === byte)
}

function payloadAt(head, runtime) {
  const old = elfSize(head)
  if (!startsWith(head, old, SQUASHFS)) {
    throw new Error(`no squashfs where the AppImage's runtime ends (byte ${old})`)
  }
  if (!startsWith(runtime, 8, TYPE2)) {
    throw new Error('the runtime is not a type-2 AppImage runtime')
  }
  if (elfSize(runtime) !== runtime.length) {
    throw new Error('the runtime has bytes after its ELF, which would hide the squashfs from it')
  }
  return old
}

function swap(appimage, runtime) {
  const old = payloadAt(appimage, runtime)
  const out = new Uint8Array(runtime.length + appimage.length - old)
  out.set(runtime, 0)
  out.set(appimage.subarray(old), runtime.length)
  return out
}

function has(appimage, runtime) {
  if (appimage.length <= runtime.length) return false
  for (let i = 0; i < runtime.length; i++) if (appimage[i] !== runtime[i]) return false
  return startsWith(appimage, runtime.length, SQUASHFS)
}

const LIBRARY_DIR = 'usr/lib'
const LIBRARIES = [
  'libXss.so.1',
  'libXtst.so.6',
  'libappindicator.so.1',
  'libgconf-2.so.4',
  'libindicator.so.7',
  'libnotify.so.4'
]

function entriesOf(listing) {
  const entries = []
  for (const line of String(listing).split('\n')) {
    if (line === '') continue
    const m = /^([-dl][-rwxsStT]{9})\s+\S+\s+(\d+)\s+(\S+ \S+)\s+squashfs-root(\/.*)?$/.exec(line)
    if (!m) throw new Error(`unsquashfs listed an entry this build can't read: ${line}`)
    const [, mode, size, time, rest = ''] = m
    if (rest === '') continue
    const type = mode[0]
    const path = type === 'l' ? rest.slice(1).replace(/ -> .*$/, '') : rest.slice(1)
    const key =
      type === 'd' ? `${mode} ${rest}` : `${type === 'l' ? 'l' : mode} ${size} ${time} ${rest}`
    entries.push({ path, dir: type === 'd', key })
  }
  return entries
}

function strip(entries) {
  const prefix = LIBRARY_DIR + '/'
  const inside = entries.filter((one) => one.path.startsWith(prefix))
  const unknown = inside.filter(
    (one) => one.dir || !LIBRARIES.includes(one.path.slice(prefix.length))
  )
  if (unknown.length > 0) {
    throw new Error(
      `the AppImage has ${unknown.map((one) => one.path).join(', ')}, which isn't one of the ` +
        "libraries app-builder adds that this build knows (scripts/appimage-runtime.js's " +
        'LIBRARIES): read its license and whether Capy needs it before it ships'
    )
  }
  const files = inside.map((one) => one.path).sort()
  const dirs = files.length > 0 && entries.some((one) => one.dir && one.path === LIBRARY_DIR)
  return { files, dirs: dirs ? [LIBRARY_DIR] : [] }
}

function sha256(bytes) {
  return require('crypto').createHash('sha256').update(bytes).digest('hex')
}

async function runtimeFor(arch, options = {}) {
  const { version, files } = pinned()
  const want = files[arch]
  if (!want) throw new Error(`no AppImage runtime for ${arch}`)
  const fs = require('fs')
  const path = require('path')
  const cache = options.cache || defaultCache()
  const download = options.download || curl
  const name = want.url.slice(want.url.lastIndexOf('/') + 1)
  const file = path.join(cache, `${version}-${name}`)
  const good = (bytes) => bytes && bytes.length === want.size && sha256(bytes) === want.sha256
  let bytes = read(fs, file)
  if (good(bytes)) return bytes
  fs.mkdirSync(cache, { recursive: true })
  const part = file + '.part'
  try {
    await download(want.url, part)
    bytes = read(fs, part)
    if (!good(bytes)) {
      throw new Error(`${name} from ${want.url} isn't the file this build pins (SHA-256 differs)`)
    }
    fs.renameSync(part, file)
    return bytes
  } finally {
    fs.rmSync(part, { force: true })
  }
}

function read(fs, file) {
  try {
    return new Uint8Array(fs.readFileSync(file))
  } catch {
    return null
  }
}

function curl(url, file) {
  require('child_process').execFileSync('curl', ['-sSfL', '--retry', '3', '-o', file, url], {
    stdio: ['ignore', 'ignore', 'inherit']
  })
}

function defaultCache() {
  const os = require('os')
  const path = require('path')
  const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache')
  return path.join(base, 'capy-build', 'appimage-runtime')
}

const HEAD = 4 * 1024 * 1024

function readHead(fs, file) {
  const fd = fs.openSync(file, 'r')
  try {
    const head = new Uint8Array(Math.min(HEAD, fs.fstatSync(fd).size))
    fs.readSync(fd, head, 0, head.length, 0)
    return head
  } finally {
    fs.closeSync(fd)
  }
}

async function useStaticRuntime(file, arch, options = {}) {
  const fs = require('fs')
  const { pipeline } = require('stream/promises')
  const runtime = options.runtime || (await runtimeFor(arch, options))
  const head = readHead(fs, file)
  if (has(head, runtime)) return { changed: false }
  const old = payloadAt(head, runtime)
  const temp = file + '.runtime'
  try {
    fs.writeFileSync(temp, runtime, { mode: 0o755 })
    await pipeline(
      fs.createReadStream(file, { start: old }),
      fs.createWriteStream(temp, { flags: 'a' })
    )
    const size = fs.statSync(file).size
    if (fs.statSync(temp).size !== runtime.length + size - old) {
      throw new Error('the new AppImage came out short')
    }
    fs.chmodSync(temp, 0o755)
    fs.renameSync(temp, file)
    return { changed: true, from: size, to: runtime.length + size - old }
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

async function check(file, arch, options = {}) {
  const fs = require('fs')
  const runtime = options.runtime || (await runtimeFor(arch, options))
  return has(readHead(fs, file), runtime)
}

function squashfsAt(fs, file) {
  const head = readHead(fs, file)
  const at = elfSize(head)
  if (!startsWith(head, at, SQUASHFS)) {
    throw new Error(`no squashfs where the AppImage's runtime ends (byte ${at})`)
  }
  return { head: head.subarray(0, at), at }
}

function squashfs(tool, args, { out = false } = {}) {
  try {
    return require('child_process').execFileSync(tool, args, {
      stdio: ['ignore', out ? 'pipe' : 'ignore', 'pipe'],
      maxBuffer: 256 * 1024 * 1024,
      encoding: 'utf8'
    })
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(
        `${tool} isn't on the PATH: install squashfs-tools (apt install squashfs-tools)`
      )
    }
    throw new Error(`${tool} failed: ${String(err.stderr || err.message).trim()}`)
  }
}

function listOf(file, at, tools = {}) {
  return entriesOf(
    squashfs(tools.unsquashfs || 'unsquashfs', ['-o', String(at), '-lls', file], { out: true })
  )
}

function bundledLibraries(file, options = {}) {
  const fs = require('fs')
  const prefix = LIBRARY_DIR + '/'
  const { at } = squashfsAt(fs, file)
  return listOf(file, at, options)
    .filter((one) => one.path === LIBRARY_DIR || one.path.startsWith(prefix))
    .map((one) => one.path)
}

async function withoutBundledLibraries(file, options = {}) {
  const fs = require('fs')
  const path = require('path')
  const { pipeline } = require('stream/promises')
  const { head, at } = squashfsAt(fs, file)
  const before = listOf(file, at, options)
  const { files, dirs } = strip(before)
  if (files.length === 0) return { changed: false, removed: [] }
  const work = fs.mkdtempSync(file + '.libs-')
  try {
    const root = path.join(work, 'root')
    squashfs(options.unsquashfs || 'unsquashfs', ['-o', String(at), '-d', root, '-n', '-q', file])
    for (const one of files) fs.rmSync(path.join(root, one))
    for (const one of dirs) fs.rmdirSync(path.join(root, one))
    const payload = path.join(work, 'payload.squashfs')
    squashfs(options.mksquashfs || 'mksquashfs', [root, payload, ...PACK])
    const gone = new Set([...files, ...dirs])
    const want = before.filter((one) => !gone.has(one.path)).map((one) => one.key)
    const got = listOf(payload, 0, options).map((one) => one.key)
    if (want.length !== got.length || want.some((key, i) => key !== got[i])) {
      throw new Error(
        'the squashfs packed again differs from the old one in more than the libraries'
      )
    }
    const out = path.join(work, 'AppImage')
    fs.writeFileSync(out, head, { mode: 0o755 })
    await pipeline(fs.createReadStream(payload), fs.createWriteStream(out, { flags: 'a' }))
    fs.chmodSync(out, 0o755)
    const from = fs.statSync(file).size
    fs.renameSync(out, file)
    return { changed: true, removed: files, from, to: fs.statSync(file).size }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

const PACK = [
  '-noappend',
  '-all-root',
  '-no-xattrs',
  '-no-fragments',
  '-comp',
  'gzip',
  '-b',
  '131072',
  '-no-progress',
  '-quiet'
]

module.exports = {
  pinned,
  elfSize,
  payloadAt,
  swap,
  has,
  runtimeFor,
  useStaticRuntime,
  check,
  LIBRARIES,
  entriesOf,
  strip,
  bundledLibraries,
  withoutBundledLibraries
}

if (require.main === module) {
  const args = process.argv.slice(2)
  const mode = args[0] === '--check' || args[0] === '--fetch' ? args.shift() : ''
  const [file, arch] = mode === '--fetch' ? [null, args[0]] : args
  const say = (line) => console.log(`${file || 'the AppImage runtime'}: ${line}`)
  const run =
    mode === '--fetch'
      ? runtimeFor(arch).then(() => say(`type2-runtime ${pinned().version} for ${arch}, checked`))
      : mode === '--check'
        ? check(file, arch).then((ok) => {
            say(
              ok
                ? `the static runtime of type2-runtime ${pinned().version}, no libfuse2 needed`
                : 'not the static runtime'
            )
            const left = bundledLibraries(file)
            say(left.length ? `still has ${left.join(', ')}` : 'none of app-builder’s usr/lib')
            if (!ok || left.length) process.exitCode = 1
          })
        : useStaticRuntime(file, arch)
            .then((result) => say(result.changed ? 'the static runtime is in' : 'had it already'))
            .then(() => withoutBundledLibraries(file))
            .then((result) =>
              say(
                result.changed
                  ? `took out ${result.removed.join(', ')}`
                  : 'had none of app-builder’s libraries'
              )
            )
  run.catch((err) => {
    console.error(`${file || 'the AppImage runtime'}: ${err.message}`)
    process.exitCode = 1
  })
}
