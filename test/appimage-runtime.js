// 16z: the AppImage needs no libfuse2. scripts/appimage-runtime.js puts the AppImage project's
// static runtime in front of the squashfs app-builder made, in place of the libfuse2 one, and leaves
// the squashfs byte for byte. Here on small ELF files of the shape the runtimes have (a 64-bit
// little-endian header, its section headers at the end, "AI\x02" at byte 8)
const test = require('brittle')
const runtime = require('../scripts/appimage-runtime.js')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

// An ELF of `size` bytes whose section header table (shnum entries of 64 bytes) ends the file, the
// last section ending at `lastEnd` (default: before the table)
function elf(size, { shnum = 3, lastEnd = 64, type2 = true } = {}) {
  const bytes = new Uint8Array(size)
  bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1], 0)
  if (type2) bytes.set([0x41, 0x49, 0x02], 8)
  const view = new DataView(bytes.buffer)
  const shoff = size - 64 * shnum
  view.setBigUint64(0x28, BigInt(shoff), true)
  view.setUint16(0x3a, 64, true)
  view.setUint16(0x3c, shnum, true)
  const last = shoff + 64 * (shnum - 1)
  view.setBigUint64(last + 0x18, BigInt(lastEnd - 16), true) // sh_offset
  view.setBigUint64(last + 0x20, 16n, true) // sh_size
  for (let i = 64; i < shoff; i++) bytes[i] = i % 251
  return bytes
}

const squashfs = (size) => {
  const bytes = new Uint8Array(size)
  for (let i = 0; i < size; i++) bytes[i] = (i * 7) % 256
  bytes.set([0x68, 0x73, 0x71, 0x73], 0) // "hsqs"
  return bytes
}

const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

test('an ELF ends where the runtime itself says: its section headers or its last section', (t) => {
  t.is(runtime.elfSize(elf(4096)), 4096, 'the section headers end the file')
  const late = elf(4096, { lastEnd: 6000 })
  t.is(runtime.elfSize(join(late, new Uint8Array(3000))), 6000, 'a section after the table')
  t.exception(() => runtime.elfSize(new Uint8Array(100)), /not an ELF/)
  const narrow = elf(4096)
  narrow[4] = 1
  t.exception(() => runtime.elfSize(narrow), /64-bit little-endian/, 'only the two runtimes’ kind')
  t.exception(() => runtime.elfSize(elf(4096).subarray(0, 4000)), /run past the file/)
  const none = elf(4096)
  new DataView(none.buffer).setUint16(0x3c, 0, true)
  t.exception(() => runtime.elfSize(none), /no section headers/)
})

test('the new runtime goes in front of the same squashfs, and only once', (t) => {
  const old = elf(2048)
  const fs = squashfs(5000)
  const appimage = join(old, fs)
  const next = elf(3072)
  t.is(runtime.payloadAt(appimage, next), 2048, 'the squashfs starts where the old runtime ends')
  const swapped = runtime.swap(appimage, next)
  t.is(swapped.length, 3072 + 5000)
  t.alike(swapped.subarray(0, 3072), next, 'the static runtime first')
  t.alike(swapped.subarray(3072), fs, 'then the squashfs, byte for byte')
  t.is(runtime.elfSize(swapped), 3072, 'where the new runtime will look for it')
  t.ok(runtime.has(swapped, next), 'it has the runtime now')
  t.absent(runtime.has(appimage, next), 'the maker’s AppImage didn’t')
  t.absent(runtime.has(next, next), 'a runtime alone is no AppImage')
})

test('nothing is swapped when either side isn’t what it should be', (t) => {
  const old = elf(2048)
  const next = elf(3072)
  t.exception(
    () => runtime.swap(join(old, new Uint8Array(5000)), next),
    /no squashfs where the AppImage's runtime ends/
  )
  t.exception(
    () => runtime.swap(join(old, squashfs(5000)), elf(3072, { type2: false })),
    /not a type-2 AppImage runtime/
  )
  t.exception(
    () => runtime.swap(join(old, squashfs(5000)), join(next, new Uint8Array(10))),
    /bytes after its ELF/
  )
})

test('the runtime is the file this build pins, downloaded once and checked', async (t) => {
  const { version, files } = runtime.pinned()
  t.is(version, '20251108', "fixed.json's entry, where the notices name it")
  t.alike(Object.keys(files), ['x64', 'arm64'], 'both AppImages')
  const base = 'https://github.com/AppImage/type2-runtime/releases/download/20251108/'
  t.is(files.x64.url, base + 'runtime-x86_64')
  t.is(files.arm64.url, base + 'runtime-aarch64')
  t.ok(
    Object.values(files).every((file) => /^[0-9a-f]{64}$/.test(file.sha256) && file.size > 0),
    'each with its SHA-256 and size'
  )
  await t.exception(runtime.runtimeFor('ia32'), /no AppImage runtime for ia32/)
  if (isBare) return
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-runtime-'))
  t.teardown(() => fs.rmSync(cache, { recursive: true, force: true }))
  const asked = []
  const download = (bytes) => (url, file) => {
    asked.push(url)
    if (!bytes) throw new Error('curl: (22) The requested URL returned error: 404')
    fs.writeFileSync(file, bytes)
  }
  await t.exception(
    runtime.runtimeFor('x64', { cache, download: download(null) }),
    /returned error: 404/
  )
  t.is(asked[0], base + 'runtime-x86_64')
  await t.exception(
    runtime.runtimeFor('arm64', { cache, download: download(elf(4096)) }),
    /isn't the file this build pins/,
    'another file under that name is refused'
  )
  t.alike(fs.readdirSync(cache), [], 'and never kept')
  fs.writeFileSync(path.join(cache, '20251108-runtime-aarch64'), elf(4096))
  await t.exception(
    runtime.runtimeFor('arm64', { cache, download: download(elf(4096)) }),
    /isn't the file this build pins/,
    'a cached file that isn’t it is downloaded again, and checked again'
  )
  t.is(asked.length, 3)
})

test(
  'the AppImage file is rewritten in place, streamed, and stays executable',
  { skip: isBare },
  async (t) => {
    const fs = require('fs')
    const os = require('os')
    const path = require('path')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-appimage-'))
    t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
    const file = path.join(dir, 'Capy-1.0.12-x64.AppImage')
    const payload = squashfs(6 * 1024 * 1024) // past the head the swap reads
    fs.writeFileSync(file, join(elf(2048), payload), { mode: 0o755 })
    const next = elf(3072)

    t.absent(await runtime.check(file, 'x64', { runtime: next }))
    t.alike(await runtime.useStaticRuntime(file, 'x64', { runtime: next }), {
      changed: true,
      from: 2048 + payload.length,
      to: 3072 + payload.length
    })
    const out = new Uint8Array(fs.readFileSync(file))
    t.alike(out.subarray(0, 3072), next)
    t.ok(Buffer.from(out.subarray(3072)).equals(Buffer.from(payload)), 'the squashfs, whole')
    t.is(fs.statSync(file).mode & 0o777, 0o755, 'executable')
    t.alike(fs.readdirSync(dir), ['Capy-1.0.12-x64.AppImage'], 'no temporary file left')
    t.ok(await runtime.check(file, 'x64', { runtime: next }))
    t.alike(await runtime.useStaticRuntime(file, 'x64', { runtime: next }), { changed: false })

    fs.writeFileSync(file, join(elf(2048), new Uint8Array(100)))
    await t.exception(runtime.useStaticRuntime(file, 'x64', { runtime: next }), /no squashfs/)
    t.is(fs.statSync(file).size, 2148, 'a file that isn’t an AppImage is left as it was')
  }
)

// app-builder's lib/x64, which it copies into usr/lib of an x64 AppImage: none of it ships (16z)
const LISTING = [
  'drwxr-xr-x root/root                39 2026-10-23 21:13 squashfs-root',
  'lrwxrwxrwx root/root                45 2026-10-23 21:13 squashfs-root/.DirIcon -> usr/share/icons/hicolor/512x512/apps/Capy.png',
  '-rwxr-xr-x root/root              2658 2026-10-23 21:13 squashfs-root/AppRun',
  '-rwxr-xr-x root/root         203009240 2026-10-23 21:13 squashfs-root/Capy',
  'drwxr-xr-x root/root                39 2026-10-23 21:13 squashfs-root/usr',
  'drwxr-xr-x root/root               152 2026-10-23 21:13 squashfs-root/usr/lib',
  '-rw-r--r-- root/root             14488 2019-06-18 02:21 squashfs-root/usr/lib/libXss.so.1',
  '-rw-r--r-- root/root             22880 2019-06-18 02:21 squashfs-root/usr/lib/libXtst.so.6',
  '-rw-r--r-- root/root             52128 2019-06-18 02:21 squashfs-root/usr/lib/libappindicator.so.1',
  '-rw-r--r-- root/root            192296 2019-06-18 02:21 squashfs-root/usr/lib/libgconf-2.so.4',
  '-rw-r--r-- root/root             60648 2019-06-18 02:21 squashfs-root/usr/lib/libindicator.so.7',
  '-rw-r--r-- root/root             31304 2019-06-18 02:21 squashfs-root/usr/lib/libnotify.so.4',
  'drwxr-xr-x root/root                28 2026-10-23 21:13 squashfs-root/usr/share',
  '-rw-r--r-- root/root             29004 2026-10-23 21:11 squashfs-root/usr/share/icons/hicolor/256x256/apps/Capy file.png',
  ''
].join('\n')

test('the squashfs listing is read entry by entry, the same entry packed again keeping its key', (t) => {
  const entries = runtime.entriesOf(LISTING)
  t.is(entries.length, 13, 'every entry but the root')
  t.alike(entries[0], {
    path: '.DirIcon',
    dir: false,
    key: 'l 45 2026-10-23 21:13 /.DirIcon -> usr/share/icons/hicolor/512x512/apps/Capy.png'
  })
  t.alike(
    entries[3],
    { path: 'usr', dir: true, key: 'drwxr-xr-x /usr' },
    'a directory: no size or time'
  )
  t.is(entries[12].path, 'usr/share/icons/hicolor/256x256/apps/Capy file.png', 'a space in a name')
  const mac = runtime.entriesOf(LISTING.replace('lrwxrwxrwx', 'lrwxr-xr-x').replace(' 39 ', ' 28 '))
  t.alike(
    mac.map((one) => one.key),
    entries.map((one) => one.key),
    "a link's mode (a Mac's umask) and a directory's size don't count"
  )
  t.exception(
    () => runtime.entriesOf('crw-r--r-- root/root 1,  3 2026-10-23 21:13 squashfs-root/null'),
    /an entry this build can't read/,
    'an entry it can’t read stops it, never skipped'
  )
})

test('the six libraries and their usr/lib come out, and nothing else does', (t) => {
  t.alike(runtime.LIBRARIES, [
    'libXss.so.1',
    'libXtst.so.6',
    'libappindicator.so.1',
    'libgconf-2.so.4',
    'libindicator.so.7',
    'libnotify.so.4'
  ])
  t.alike(runtime.strip(runtime.entriesOf(LISTING)), {
    files: runtime.LIBRARIES.map((name) => 'usr/lib/' + name),
    dirs: ['usr/lib']
  })
  const arm64 = LISTING.split('\n')
    .filter((line) => !line.includes('usr/lib'))
    .join('\n')
  t.alike(runtime.strip(runtime.entriesOf(arm64)), { files: [], dirs: [] }, 'arm64 has none')
  const more = LISTING.replace('usr/lib/libXss.so.1', 'usr/lib/libfoo.so.1')
  t.exception(
    () => runtime.strip(runtime.entriesOf(more)),
    /usr\/lib\/libfoo.so.1, which isn't one of the libraries app-builder adds/,
    'a library nobody read the license of stops the build'
  )
  const nested = LISTING.replace(
    'squashfs-root/usr/share\n',
    'squashfs-root/usr/share\ndrwxr-xr-x root/root 3 2026-10-23 21:13 squashfs-root/usr/lib/gio\n'
  )
  t.exception(() => runtime.strip(runtime.entriesOf(nested)), /usr\/lib\/gio/)
})

test('squashfs-tools missing says what to install', { skip: isBare }, async (t) => {
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-appimage-'))
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'Capy-1.0.12-x64.AppImage')
  fs.writeFileSync(file, join(elf(2048), squashfs(5000)), { mode: 0o755 })
  await t.exception(
    runtime.withoutBundledLibraries(file, { unsquashfs: 'capy-no-such-unsquashfs' }),
    /capy-no-such-unsquashfs isn't on the PATH: install squashfs-tools/
  )
  fs.writeFileSync(file, join(elf(2048), new Uint8Array(100)))
  await t.exception(runtime.withoutBundledLibraries(file), /no squashfs where/)
})

// The real tools on a small AppImage: where squashfs-tools is (a Linux build machine, Homebrew).
// There, not whether -version exits 0, which unsquashfs 4.7's doesn't
const hasTools =
  !isBare &&
  ['mksquashfs', 'unsquashfs'].every(
    (tool) => !require('child_process').spawnSync(tool, ['-version']).error
  )

test(
  'the squashfs is packed again without them, behind the same runtime, and checked',
  { skip: !hasTools },
  async (t) => {
    const fs = require('fs')
    const os = require('os')
    const path = require('path')
    const { execFileSync } = require('child_process')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-appimage-'))
    t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
    const stage = path.join(dir, 'stage')
    const tree = {
      AppRun: '#!/bin/sh\n',
      Capy: 'electron',
      'resources/app/package.json': '{}',
      'usr/share/icons/hicolor/512x512/apps/Capy.png': 'png'
    }
    for (const name of runtime.LIBRARIES) tree['usr/lib/' + name] = name
    for (const [name, text] of Object.entries(tree)) {
      fs.mkdirSync(path.dirname(path.join(stage, name)), { recursive: true })
      fs.writeFileSync(path.join(stage, name), text)
    }
    fs.chmodSync(path.join(stage, 'AppRun'), 0o755)
    fs.symlinkSync('usr/share/icons/hicolor/512x512/apps/Capy.png', path.join(stage, '.DirIcon'))
    const pack = (from, to) =>
      execFileSync(
        'mksquashfs',
        [from, to, '-noappend', '-all-root', '-no-xattrs', '-quiet', '-no-progress'],
        { stdio: 'ignore' }
      )
    pack(stage, path.join(dir, 'made.squashfs'))
    const head = elf(2048)
    const file = path.join(dir, 'Capy-1.0.12-x64.AppImage')
    fs.writeFileSync(file, join(head, fs.readFileSync(path.join(dir, 'made.squashfs'))), {
      mode: 0o755
    })

    t.alike(runtime.bundledLibraries(file), [
      'usr/lib',
      ...runtime.LIBRARIES.map((name) => 'usr/lib/' + name)
    ])
    const result = await runtime.withoutBundledLibraries(file)
    t.ok(result.changed)
    t.alike(
      result.removed,
      runtime.LIBRARIES.map((name) => 'usr/lib/' + name)
    )
    const out = new Uint8Array(fs.readFileSync(file))
    t.alike(out.subarray(0, 2048), head, 'the runtime it had, first')
    t.is(fs.statSync(file).mode & 0o777, 0o755, 'executable')
    t.alike(runtime.bundledLibraries(file), [], 'none of usr/lib left')
    const listed = execFileSync('unsquashfs', ['-o', '2048', '-l', file], { encoding: 'utf8' })
    t.alike(
      listed.trim().split('\n'),
      [
        'squashfs-root',
        'squashfs-root/.DirIcon',
        'squashfs-root/AppRun',
        'squashfs-root/Capy',
        'squashfs-root/resources',
        'squashfs-root/resources/app',
        'squashfs-root/resources/app/package.json',
        'squashfs-root/usr',
        'squashfs-root/usr/share',
        'squashfs-root/usr/share/icons',
        'squashfs-root/usr/share/icons/hicolor',
        'squashfs-root/usr/share/icons/hicolor/512x512',
        'squashfs-root/usr/share/icons/hicolor/512x512/apps',
        'squashfs-root/usr/share/icons/hicolor/512x512/apps/Capy.png'
      ],
      'everything else still there'
    )
    const content = execFileSync('unsquashfs', [
      '-o',
      '2048',
      '-cat',
      file,
      'resources/app/package.json'
    ])
    t.is(String(content), '{}', 'with its bytes')
    t.alike(fs.readdirSync(dir).sort(), ['Capy-1.0.12-x64.AppImage', 'made.squashfs', 'stage'])
    t.alike(await runtime.withoutBundledLibraries(file), { changed: false, removed: [] }, 'once')

    // a pack that comes out with anything more or less than the old tree is refused
    fs.writeFileSync(file, join(head, fs.readFileSync(path.join(dir, 'made.squashfs'))))
    const before = fs.readFileSync(file)
    const wrong = path.join(dir, 'mksquashfs-wrong')
    fs.writeFileSync(wrong, '#!/bin/sh\necho extra > "$1/extra"\nexec mksquashfs "$@"\n', {
      mode: 0o755
    })
    await t.exception(
      runtime.withoutBundledLibraries(file, { mksquashfs: wrong }),
      /differs from the old one in more than the libraries/
    )
    t.ok(fs.readFileSync(file).equals(before), 'the AppImage is left as it was')
    t.absent(
      fs.readdirSync(dir).some((name) => name.includes('.libs-')),
      'and nothing of the work'
    )

    // a library in usr/lib that isn't one of the six stops it before anything is unpacked
    fs.writeFileSync(path.join(stage, 'usr/lib/libfoo.so.1'), 'foo')
    pack(stage, path.join(dir, 'made.squashfs'))
    fs.writeFileSync(file, join(head, fs.readFileSync(path.join(dir, 'made.squashfs'))))
    await t.exception(runtime.withoutBundledLibraries(file), /usr\/lib\/libfoo.so.1/)
  }
)
