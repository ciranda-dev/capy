// An AppImage that needs no libfuse2. pear-electron-forge-maker-appimage builds the AppImage with
// app-builder, which writes the type-2 runtime of electron-builder-binaries' appimage-12.0.1 in
// front of the squashfs: that runtime dlopen()s libfuse.so.2, which Ubuntu 22.04 and later don't
// install. Neither the maker nor app-builder has an option for another runtime, so
// forge.config.js's postMake hands each AppImage the maker made to this file, which puts the
// AppImage project's own static runtime (github.com/AppImage/type2-runtime) in place of the old one
// and leaves the squashfs after it byte for byte as it was.
//
// An AppImage is an ELF runtime with the squashfs right after its last byte: the runtime finds its
// payload at its own ELF size, so the squashfs needs no change when the runtime does (the mount
// passes offset=<ELF size>). The static runtime links libfuse 3 into itself and still mounts with
// the setuid fusermount the desktop has; it reads gzip and zstd squashfs, and app-builder's
// mksquashfs writes gzip.
//
// The runtime is a release file of AppImage/type2-runtime, downloaded with curl while making (as
// scripts/lgpl-sources.js fetches its sources) and checked against its SHA-256. The pins are the
// `appimage-runtime` entry of scripts/notices/fixed.json, where the notices list it with what it
// carries.
//
// The same app-builder step also copies six old libraries (libXss, libXtst, libgconf-2, libnotify,
// libappindicator, libindicator) from its lib/x64 folder into usr/lib of every x64 AppImage, and
// neither the maker nor app-builder can leave them out. Capy needs none of them: its tray is a
// StatusNotifierItem over D-Bus (never an AppIndicator, and these are GTK 2 builds besides),
// nothing it ships names GConf, XScreenSaver or XTest, and its notifications dlopen()
// libnotify.so.4, which every desktop has (this 2014 copy took over the desktop's own; where none
// is, Electron turns notifications off and nothing else changes). So they go, and libindicator's
// GPL with them: the squashfs is unpacked, the six and the usr/lib they leave empty removed, and it
// is packed again as app-builder packs it (gzip, 128 KiB blocks, every file root's, no xattrs, no
// fragments) behind the runtime. A file in usr/lib that isn't one of the six stops the build
// instead of shipping unread. It needs squashfs-tools (4.5 or later: unsquashfs's -offset) on the
// PATH, which the Linux CI jobs install.
//
//   node scripts/appimage-runtime.js <file.AppImage> <x64|arm64>   swaps the runtime of one and
//     takes app-builder's libraries out of it
//   node scripts/appimage-runtime.js --check <file.AppImage> <x64|arm64>   says whether it has the
//     static runtime and none of those libraries
//   node scripts/appimage-runtime.js --fetch <x64|arm64>   downloads and checks the runtime only

// fixed.json's entry: { version, downloads: { x64, arm64 } }, each { url, size, sha256 }
function pinned() {
  const entry = require('./notices/fixed.json').linux.find((one) => one.id === 'appimage-runtime')
  return { version: entry.version, files: entry.downloads }
}

const SQUASHFS = [0x68, 0x73, 0x71, 0x73] // "hsqs", a little-endian squashfs superblock's magic
const TYPE2 = [0x41, 0x49, 0x02] // "AI\x02" at offset 8: a type-2 AppImage runtime

// The size of the ELF at the start of `bytes`, as the runtime itself works it out (runtime.c,
// appimage_get_elf_size): the end of the section header table or of the last section, whichever is
// later. Only a 64-bit little-endian ELF, which x86_64's and aarch64's are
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

// Where the squashfs of an AppImage starts, from the file's first bytes (`head`, which holds the
// whole runtime: under a megabyte), checking that `runtime` can take the old one's place. Throws
// when either isn't what it should be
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

// The AppImage `appimage` with `runtime` in place of the runtime it has: the runtime's bytes, then
// every byte of the old file from its squashfs on
function swap(appimage, runtime) {
  const old = payloadAt(appimage, runtime)
  const out = new Uint8Array(runtime.length + appimage.length - old)
  out.set(runtime, 0)
  out.set(appimage.subarray(old), runtime.length)
  return out
}

// Whether `appimage` already starts with `runtime` and has its squashfs right after it
function has(appimage, runtime) {
  if (appimage.length <= runtime.length) return false
  for (let i = 0; i < runtime.length; i++) if (appimage[i] !== runtime[i]) return false
  return startsWith(appimage, runtime.length, SQUASHFS)
}

// app-builder's lib/x64, which it copies into usr/lib of the AppImage (the list above)
const LIBRARY_DIR = 'usr/lib'
const LIBRARIES = [
  'libXss.so.1',
  'libXtst.so.6',
  'libappindicator.so.1',
  'libgconf-2.so.4',
  'libindicator.so.7',
  'libnotify.so.4'
]

// The entries of a squashfs from `unsquashfs -lls` (with "squashfs-root" as the prefix it lists
// under): each one's path inside it, whether it's a directory, and a key that is the same for the
// same entry packed again (its type and mode, a file's size and time, a link's target; not a
// directory's size or time, which a removed child changes, nor a link's mode, which Linux keeps
// at 777 and a Mac at its umask's)
function entriesOf(listing) {
  const entries = []
  for (const line of String(listing).split('\n')) {
    if (line === '') continue
    const m = /^([-dl][-rwxsStT]{9})\s+\S+\s+(\d+)\s+(\S+ \S+)\s+squashfs-root(\/.*)?$/.exec(line)
    if (!m) throw new Error(`unsquashfs listed an entry this build can't read: ${line}`)
    const [, mode, size, time, rest = ''] = m
    if (rest === '') continue // the root itself
    const type = mode[0]
    const path = type === 'l' ? rest.slice(1).replace(/ -> .*$/, '') : rest.slice(1)
    const key =
      type === 'd' ? `${mode} ${rest}` : `${type === 'l' ? 'l' : mode} ${size} ${time} ${rest}`
    entries.push({ path, dir: type === 'd', key })
  }
  return entries
}

// What to take out of a squashfs with these entries: app-builder's six libraries in usr/lib, and
// usr/lib once nothing else is in it. Anything else in usr/lib throws: a library this build hasn't
// read the license of and decided on never ships by default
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

// ---- The build's side: Node only (forge.config.js, CI), never the app or Bare

function sha256(bytes) {
  return require('crypto').createHash('sha256').update(bytes).digest('hex')
}

// The runtime for `arch`, from the cache folder or downloaded, and always checked. `options.download`
// (url, file) puts the file there, curl by default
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

const HEAD = 4 * 1024 * 1024 // more than any runtime: where the old one ends and the squashfs starts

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

// The AppImage at `file` with the static runtime, written in place: a new file (the runtime, then
// the old file's bytes from its squashfs on, streamed) renamed over the old one, executable as the
// maker left it
// (`options.runtime`: the runtime's bytes, already checked, in place of runtimeFor's)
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

// Whether the AppImage at `file` starts with the static runtime, its squashfs right after it
async function check(file, arch, options = {}) {
  const fs = require('fs')
  const runtime = options.runtime || (await runtimeFor(arch, options))
  return has(readHead(fs, file), runtime)
}

// Where the squashfs of the AppImage at `file` starts: its runtime's ELF end, checked
function squashfsAt(fs, file) {
  const head = readHead(fs, file)
  const at = elfSize(head)
  if (!startsWith(head, at, SQUASHFS)) {
    throw new Error(`no squashfs where the AppImage's runtime ends (byte ${at})`)
  }
  return { head: head.subarray(0, at), at }
}

// squashfs-tools, run with `args`; its output when `out`. Says which package to install when the
// tool isn't there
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

// The entries of the squashfs in `file`, `at` bytes in (0: a squashfs file alone)
function listOf(file, at, tools = {}) {
  return entriesOf(
    squashfs(tools.unsquashfs || 'unsquashfs', ['-o', String(at), '-lls', file], { out: true })
  )
}

// What of app-builder's usr/lib the AppImage at `file` still has (none, once it's made)
function bundledLibraries(file, options = {}) {
  const fs = require('fs')
  const prefix = LIBRARY_DIR + '/'
  const { at } = squashfsAt(fs, file)
  return listOf(file, at, options)
    .filter((one) => one.path === LIBRARY_DIR || one.path.startsWith(prefix))
    .map((one) => one.path)
}

// The AppImage at `file` without app-builder's libraries, written in place: its squashfs unpacked
// into a folder beside it, the six and their usr/lib removed, packed again with app-builder's
// options and checked to hold every other entry as it was, then the runtime the file has followed
// by the new squashfs renamed over it. Nothing is done to an AppImage that has none of them (the
// arm64 one). `options.unsquashfs` and `options.mksquashfs` name the tools (on the PATH by default)
async function withoutBundledLibraries(file, options = {}) {
  const fs = require('fs')
  const path = require('path')
  const { pipeline } = require('stream/promises')
  const { head, at } = squashfsAt(fs, file)
  const before = listOf(file, at, options)
  const { files, dirs } = strip(before)
  if (files.length === 0) return { changed: false, removed: [] }
  const work = fs.mkdtempSync(file + '.libs-') // beside it, so the rename stays on one disk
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

// mksquashfs's options for the squashfs packed again: app-builder's (createSquashFs in its
// appImage.go: every file root's, no xattrs, no fragments) with mksquashfs's defaults it relied
// on written out (gzip, 128 KiB blocks), which the static runtime reads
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
