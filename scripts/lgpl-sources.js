// For each release: capy-<version>-lgpl-sources.tar.gz, the
// source of every library under the GNU LGPL that this version of Capy ships, as the LGPL 2.1 (6)
// and 3.0 (4) ask of an app that ships them and FFmpeg's checklist spells out (ffmpeg.org/legal.html):
// each library's source at the exact version its prebuild was built from, the build files that
// built it (the addon's CMakeLists.txt, its port with the configure arguments, the patches it
// applies, and the addon's own binding source, which links it), and how to build the addon again
// against a modified copy. That is FFmpeg n9.0.1 (bare-ffmpeg), libheif and libde265
// (bare-heif), GPAC (bare-gpac) and libexif (bare-exif), whose versions come from
// scripts/notices/native.json and whose build files from this checkout's node_modules, and the
// FFmpeg Chromium builds for Electron (libffmpeg), at the revision the Chromium of this
// Electron names in its DEPS, with Electron's own patches to it, and libfuse, which the Linux
// AppImage's runtime links statically, with that runtime's source and its patch to libfuse.
//
// It is the release's one online step besides the upload: git and curl fetch the sources from
// the addresses native.json and fixed.json hold, on the maintainer's computer. Nothing of it is
// in the app (forge.config.js leaves scripts/ out).
//
//   node scripts/lgpl-sources.js [--out <dir>]      default out/, next to the installers
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { execFileSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const DATA = path.join(__dirname, 'notices')
const args = process.argv.slice(2)
const OUT = path.resolve(
  args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(ROOT, 'out')
)

const app = readJSON(path.join(ROOT, 'package.json'))
const native = readJSON(path.join(DATA, 'native.json'))
const fixed = readJSON(path.join(DATA, 'fixed.json'))
const NAME = `capy-${app.version}-lgpl-sources`

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-lgpl-'))
const top = path.join(work, NAME)
fs.mkdirSync(top)

try {
  const done = []
  for (const [id, lib] of Object.entries(native.libraries)) {
    if (!lib.lgpl) continue
    done.push(library(id, lib))
  }
  done.push(chromium())
  done.push(libfuse())
  fs.writeFileSync(path.join(top, 'README.txt'), readme(done))
  fs.mkdirSync(OUT, { recursive: true })
  const tarball = path.join(OUT, NAME + '.tar.gz')
  run('tar', ['-czf', tarball, '-C', work, NAME])
  const sum = crypto.createHash('sha256').update(fs.readFileSync(tarball)).digest('hex')
  const size = (fs.statSync(tarball).size / 1e6).toFixed(1)
  console.log(`${tarball} · ${size} MB · sha256 ${sum}`)
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}

// One library: its source at the version native.json names, and the build files of every addon
// that carries it, as this checkout installed them
function library(id, lib) {
  const folder = `${lib.name}-${String(lib.version).split(' ')[0]}`
  const dir = path.join(top, folder)
  console.log(`${lib.name} ${lib.version}: ${lib.git} at ${lib.ref}`)
  checkout(lib.git, lib.ref, path.join(dir, 'source'))
  const builds = []
  for (const [name, addon] of Object.entries(native.addons)) {
    const part = addon.contains.find((entry) => entry.lib === id)
    if (!part) continue
    const at = path.join(ROOT, 'node_modules', name)
    const pkg = readJSON(path.join(at, 'package.json'))
    if (!pkg) throw new Error(`${name} isn't installed: run npm ci first`)
    if (pkg.version !== addon.version) {
      throw new Error(
        `${name} is ${pkg.version} and native.json says ${addon.version}: update native.json`
      )
    }
    const build = path.join(dir, 'build', `${name}-${pkg.version}`)
    copyAddon(at, build)
    const patched = !!part.port && fs.existsSync(path.join(build, part.port, 'patches'))
    builds.push({
      name,
      version: pkg.version,
      port: part.port,
      patched,
      repository: repositoryOf(pkg)
    })
  }
  fs.writeFileSync(path.join(dir, 'HOW-IT-WAS-BUILT.txt'), howBuilt(lib, builds))
  return { folder, lib, builds }
}

// Chromium's FFmpeg, as Electron ships it: the revision Chromium's DEPS pins, and Electron's patches
function chromium() {
  const entry = fixed.lgpl.find((one) => one.id === 'chromium-ffmpeg')
  const electron = readJSON(path.join(ROOT, 'node_modules', 'electron', 'package.json')).version
  const chrome = run(require('electron'), ['-p', 'process.versions.chrome'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  }).trim()
  const deps = Buffer.from(
    run('curl', ['-sSfL', fill(entry.sources.deps, { chrome })]),
    'base64'
  ).toString('utf8')
  const revision = /'ffmpeg_revision':\s*'([0-9a-f]{40})'/.exec(deps)?.[1]
  if (!revision) throw new Error(`no ffmpeg_revision in Chromium ${chrome}'s DEPS`)
  console.log(`Chromium's FFmpeg (Electron ${electron}, Chromium ${chrome}): ${revision}`)
  const folder = `FFmpeg-chromium-${chrome}`
  const dir = path.join(top, folder)
  const source = path.join(dir, 'source')
  fs.mkdirSync(source, { recursive: true })
  const archive = path.join(work, 'chromium-ffmpeg.tar.gz')
  run('curl', ['-sSfL', '-o', archive, fill(entry.sources.archive, { revision })])
  run('tar', ['-xzf', archive, '-C', source])
  fs.rmSync(archive)
  const patches = path.join(dir, 'electron-patches')
  fs.mkdirSync(patches)
  const list = JSON.parse(run('curl', ['-sSfL', fill(entry.sources.electronPatches, { electron })]))
  for (const file of list) {
    if (file.type !== 'file' || !file.download_url) continue
    fs.writeFileSync(path.join(patches, file.name), run('curl', ['-sSfL', file.download_url]))
  }
  fs.writeFileSync(
    path.join(dir, 'HOW-IT-WAS-BUILT.txt'),
    [
      `FFmpeg as Chromium ${chrome} builds it, in Electron ${electron} (libffmpeg: Capy.app's`,
      'Electron Framework.framework/Libraries/libffmpeg.dylib, ffmpeg.dll on Windows,',
      'libffmpeg.so on Linux). License: LGPL-2.1-or-later (its LICENSE.md and COPYING.LGPLv2.1).',
      '',
      `source/ is chromium/third_party/ffmpeg at ${revision}, the ffmpeg_revision of`,
      `Chromium ${chrome}'s DEPS. Chromium builds it with GN from that tree's BUILD.gn,`,
      'ffmpeg_generated.gni and chromium/config/ (the configuration of each platform, generated',
      "by its chromium/scripts/build_ffmpeg.py), as a shared library (Electron's",
      'is_component_ffmpeg). electron-patches/ are the patches Electron applies to it, in the',
      `order .patches lists (electron/electron at v${electron}, patches/ffmpeg).`,
      '',
      "To use a modified copy: build it the way Chromium's build does (or with build_ffmpeg.py)",
      'for the same platform and put the library in place of the one in Capy.',
      ''
    ].join('\n')
  )
  return {
    folder,
    lib: { name: "FFmpeg (Chromium's, in Electron)", version: chrome, license: entry.license },
    builds: [{ name: 'electron', version: electron, port: '', repository: '' }]
  }
}

// libfuse, which the Linux AppImage's runtime links statically (16z, scripts/appimage-runtime.js):
// libfuse's release tarball as the runtime's build downloads it (checked against the same SHA-256),
// and the runtime's own source at the release Capy ships, which holds the patch it applies to
// libfuse and the scripts that build it, so the runtime can be built again with a modified libfuse
function libfuse() {
  const entry = fixed.lgpl.find((one) => one.id === 'libfuse')
  const { archive, sha256, runtime, runtimeRef } = entry.sources
  console.log(`${entry.name} ${entry.version}: ${archive}`)
  const folder = `libfuse-${entry.version}`
  const dir = path.join(top, folder)
  fs.mkdirSync(dir, { recursive: true })
  const tarball = path.join(dir, path.basename(archive))
  run('curl', ['-sSfL', '-o', tarball, archive])
  const sum = crypto.createHash('sha256').update(fs.readFileSync(tarball)).digest('hex')
  if (sum !== sha256) throw new Error(`${path.basename(archive)} isn't the file fixed.json pins`)
  console.log(`AppImage/type2-runtime: ${runtime} at ${runtimeRef}`)
  checkout(runtime, runtimeRef, path.join(dir, 'type2-runtime'))
  fs.writeFileSync(
    path.join(dir, 'HOW-IT-WAS-BUILT.txt'),
    [
      `libfuse ${entry.version}, in the runtime at the start of Capy's Linux AppImage`,
      `(AppImage/type2-runtime ${runtimeRef}). License: ${entry.license} (LGPL2.txt and LICENSE`,
      `in ${path.basename(archive)}).`,
      '',
      `${path.basename(archive)} is libfuse's release tarball (${archive},`,
      `SHA-256 ${sha256}), the file the runtime's build downloads.`,
      `type2-runtime/ is ${runtime} at ${runtimeRef}, without its git history: the runtime's`,
      'source (src/runtime/runtime.c, its Makefile), the patch it applies to libfuse',
      '(patches/libfuse/mount.c.diff) and the scripts that build it: scripts/common/',
      'install-dependencies.sh builds libfuse from that tarball with the patch, statically',
      '(meson, --default-library static), and src/runtime/Makefile links it with squashfuse,',
      "zstd, zlib and mimalloc into one static executable, in Alpine Linux's chroot",
      '(scripts/chroot/) or its container (scripts/docker/), as its BUILD.md says.',
      '',
      'To use a modified libfuse: point install-dependencies.sh at your copy, build the runtime',
      "for the AppImage's architecture as BUILD.md says, and put it in place of the AppImage's",
      'runtime: the AppImage is the runtime followed by a squashfs, which starts where the',
      "runtime's ELF ends; replace those first bytes with your runtime (Capy's build does",
      'exactly that, keeping the squashfs as it is).',
      ''
    ].join('\n')
  )
  return {
    folder,
    lib: { name: 'libfuse', version: entry.version, license: entry.license },
    builds: [{ name: 'AppImage/type2-runtime', version: runtimeRef, port: '', repository: runtime }]
  }
}

// A git ref's tree, without its history
function checkout(git, ref, dest) {
  const repo = path.join(work, 'repo-' + crypto.randomBytes(4).toString('hex'))
  run('git', ['init', '-q', repo])
  run('git', ['-C', repo, 'fetch', '-q', '--depth', '1', git, ref])
  const tar = repo + '.tar'
  run('git', ['-C', repo, 'archive', '--format=tar', '-o', tar, 'FETCH_HEAD'])
  fs.mkdirSync(dest, { recursive: true })
  run('tar', ['-xf', tar, '-C', dest])
  fs.rmSync(repo, { recursive: true, force: true })
  fs.rmSync(tar)
}

// An addon as npm installed it, without its prebuilds and its own node_modules: its CMakeLists.txt,
// cmake/ports (each port's configure arguments and patches), its binding source and package.json
function copyAddon(from, to) {
  fs.cpSync(from, to, {
    recursive: true,
    filter: (file) => {
      const rel = path.relative(from, file).split(path.sep)
      return rel[0] !== 'prebuilds' && rel[0] !== 'node_modules'
    }
  })
}

function howBuilt(lib, builds) {
  const lines = [
    `${lib.name} ${lib.version}. License: ${lib.license} (its COPYING, in source/).`,
    '',
    `source/ is ${lib.git} at ${lib.ref}, without its git history.`,
    ''
  ]
  for (const build of builds) {
    const port = build.port ? `${build.port}/port.cmake` : 'CMakeLists.txt'
    lines.push(
      `${build.name} ${build.version} builds it and links it statically into its addon`,
      `(build/${build.name}-${build.version}/; its repository: ${build.repository}).`,
      `  The configure arguments are the args list of ${port}; ` +
        (build.patched
          ? `the patches it applies, in order, are the PATCHES of its declare_port, in ${build.port}/patches/.`
          : 'it applies no patches.'),
      '  Which features are on is in its CMakeLists.txt (find_port).',
      `  To use a modified ${lib.name}: in the addon's repository at that version, point its`,
      `  declare_port at your copy, then npm install, bare-make generate, bare-make build and`,
      '  bare-make install (its README), and put the .bare it makes in place of',
      `  node_modules/${build.name}/prebuilds/<platform>-<arch>/ inside Capy (on a Mac, sign the`,
      '  app again, for instance codesign --force --deep --sign - Capy.app).',
      ''
    )
  }
  return lines.join('\n')
}

function readme(done) {
  return [
    `Capy ${app.version}: the source of its LGPL libraries`,
    '',
    'Capy is open-source software, Copyright © 2026 Ciranda, under the GNU Affero General Public',
    'License v3.0 only (LICENSE, inside Capy). It uses these libraries under the GNU Lesser',
    'General Public License: you may modify them, use modified versions with Capy and reverse',
    'engineer the parts of Capy that use them to debug that. Each folder has the library at the',
    'exact version this version of Capy ships, how it was built (HOW-IT-WAS-BUILT.txt) and the',
    'build files that built it.',
    '',
    ...done.map(
      ({ folder, lib, builds }) =>
        `  ${folder}/  ${lib.name} ${lib.version}, ${lib.license}, in ${builds
          .map((build) => `${build.name} ${build.version}`)
          .join(', ')}`
    ),
    '',
    'The licenses of these and every other component Capy includes are in',
    'THIRD-PARTY-NOTICES.txt inside the app, and in Settings > About > Open-source licenses.',
    ''
  ].join('\n')
}

function repositoryOf(pkg) {
  const url = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || ''
  return url.replace(/^git\+/, '').replace(/\.git$/, '')
}

function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all)
}

function run(cmd, list, options = {}) {
  return execFileSync(cmd, list, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options })
}

function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
