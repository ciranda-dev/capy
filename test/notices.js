const test = require('brittle')
const fs = require('fs')
const path = require('path')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

const notices = require('../scripts/notices.js')

function app(t, { deps = {}, packages = [], files = {} } = {}) {
  const os = require('os')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-notices-'))
  t.teardown(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
  }
  write(
    'package.json',
    JSON.stringify({
      name: 'capy',
      productName: 'Capy',
      version: '9.9.9',
      license: 'AGPL-3.0-only',
      repository: 'github:ciranda-dev/capy',
      capy: {
        site: 'https://capy.example',
        releases: 'https://releases.example/releases'
      },
      dependencies: deps
    })
  )
  write('LICENSE', 'GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3, 19 November 2007\n')
  for (const font of ['Figtree', 'JetBrainsMono', 'NotoSansArabic']) {
    write(`renderer/fonts/${font}-OFL.txt`, `Copyright 2022 The ${font} Project Authors\n`)
  }
  for (const pkg of packages) {
    const dir = 'node_modules/' + pkg.name
    write(dir + '/package.json', JSON.stringify({ version: '1.0.0', ...pkg.json, name: pkg.name }))
    for (const [file, text] of Object.entries(pkg.files || {})) write(dir + '/' + file, text)
  }
  for (const [file, text] of Object.entries(files)) write(file, text)
  const electron = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-electron-'))
  t.teardown(() => fs.rmSync(electron, { recursive: true, force: true }))
  fs.writeFileSync(path.join(electron, 'package.json'), JSON.stringify({ version: '40.1.2' }))
  fs.mkdirSync(path.join(electron, 'dist'))
  fs.writeFileSync(path.join(electron, 'dist', 'LICENSE'), 'Copyright (c) Electron contributors\n')
  return (options = {}) =>
    notices.collect({
      root,
      modules: path.join(root, 'node_modules'),
      platform: 'darwin',
      arch: 'arm64',
      electronDir: electron,
      ...options
    })
}

const MIT = 'MIT License\n\nCopyright (c) 2024 Someone\n\nPermission is hereby granted...\n'

test('licenses: an OR takes an allowed branch, an AND needs them all, and no GPL ships', (t) => {
  const ok = (expression) => notices.allowed(notices.parse(expression))
  t.ok(ok('MIT'))
  t.ok(ok('Apache-2.0'))
  t.ok(ok('(MIT OR Apache-2.0)'))
  t.ok(ok('BSD-3-Clause OR GPL-2.0'), 'a GPL alternative is taken under the other one')
  t.ok(ok('MIT/Apache-2.0'), "Cargo's slash is an OR")
  t.ok(ok('MIT AND Zlib'))
  t.absent(ok('GPL-3.0-or-later'))
  t.absent(ok('AGPL-3.0'))
  t.absent(ok('MIT AND GPL-2.0'), 'an AND with a GPL part')
  t.absent(ok('LGPL-2.1-or-later'), 'the LGPL only for the libraries native.json lists')
  t.absent(ok('UNLICENSED'))
  t.absent(ok('SEE LICENSE IN LICENSE'))
  t.is(notices.elect(notices.parse('BSD-3-Clause OR GPL-2.0')), 'BSD-3-Clause')
  t.is(notices.elect(notices.parse('GPL-2.0 OR MIT')), 'MIT')
})

test('native libraries: no GPL, but a runtime library with its exception is fine', (t) => {
  const forbidden = (expression) => notices.forbidden(notices.parse(expression))
  t.ok(forbidden('GPL-3.0-or-later'))
  t.ok(forbidden('MIT AND AGPL-3.0'))
  t.absent(forbidden('GPL-3.0-or-later WITH GCC-exception-3.1'), "libstdc++'s")
  t.absent(forbidden('Apache-2.0 WITH LLVM-exception'))
  t.absent(forbidden('LGPL-2.1-or-later'))
  t.ok(forbidden('AGPL-3.0 WITH GCC-exception-3.1'), 'no exception makes the AGPL fine')
  t.ok(forbidden('GPL-2.0-only WITH Linux-syscall-note'), 'nor one that is no linking exception')
  t.ok(forbidden('GPL-3.0-or-later WITH'), 'nor a WITH with nothing after it')
})

test("an addon part's platforms and arches are Node's names", (t) => {
  t.is(notices.partProblem({ lib: 'x', platforms: ['linux'], arches: ['x64', 'arm64'] }), null)
  t.ok(notices.partProblem({ lib: 'x', arches: ['amd64'] }), "the snap's amd64 isn't Node's")
  t.ok(notices.partProblem({ lib: 'x', arches: 'x64' }), 'a string, not a list')
  t.ok(notices.partProblem({ lib: 'x', platforms: ['windows'] }))
})

test(
  'a clean app: each package with its license, copyright and texts, and the header',
  { skip: isBare },
  (t) => {
    const collect = app(t, {
      deps: { alpha: '^1.0.0', beta: '^1.0.0' },
      packages: [
        { name: 'alpha', json: { license: 'MIT' }, files: { LICENSE: MIT } },
        { name: 'beta', json: { license: 'ISC', author: 'Bea <bea@example>' } }
      ]
    })
    const { problems, notices: made } = collect()
    t.alike(problems, [], 'nothing unknown')
    const npm = made.sections.find((section) => section.id === 'npm').items
    const alpha = npm.find((item) => item.name === 'alpha')
    t.is(alpha.license, 'MIT')
    t.alike(alpha.copyright, ['Copyright (c) 2024 Someone'])
    t.is(made.texts[alpha.texts[0]].text, MIT)
    const beta = npm.find((item) => item.name === 'beta')
    t.alike(beta.copyright, ['Copyright (c) Bea'])
    t.ok(made.texts[beta.texts[0]].text.includes('Copyright (c) Bea'), "ISC's text, Bea's")
    t.is(made.sections[0].id, 'capy', 'Capy first')
    t.alike(made.sections[0].items[0].copyright, ['Copyright © 2026 Ciranda'])
    t.is(
      made.sections[0].items[0].url,
      'https://github.com/ciranda-dev/capy',
      'where its source is'
    )
    const lgpl = made.sections.find((section) => section.id === 'lgpl').items
    t.ok(
      lgpl.some(
        (item) => item.id === 'lib:chromium-ffmpeg' && item.version === 'as in Electron 40.1.2'
      ),
      "Electron's FFmpeg is LGPL too"
    )
    t.absent(
      lgpl.some((item) => item.id === 'lib:libfuse'),
      "libfuse is the Linux AppImage's only, not a Mac's"
    )
    t.ok(
      made.sections.find((s) => s.id === 'electron').items.some((item) => item.name === 'Mantle'),
      "a Mac's frameworks"
    )
    t.is(made.app.tarball, 'capy-9.9.9-lgpl-sources.tar.gz')
    t.is(made.app.sourceAt, 'https://releases.example/releases/tag/v9.9.9')
    const llama = made.sections
      .find((s) => s.id === 'models')
      .items.find((item) => item.models.includes('LLAMA_3_2_1B_INST_Q4_0'))
    t.is(llama.builtWith, 'Built with Llama')
    t.ok(llama.notice.startsWith('Llama 3.2 is licensed under the Llama 3.2 Community License'))
    t.ok(llama.consent, 'accepted before it downloads')

    const text = notices.render(made)
    t.ok(text.includes('Capy is open-source software, Copyright © 2026 Ciranda'), 'whose it is')
    t.ok(text.includes('This software uses libraries from the FFmpeg project under the LGPLv2.1.'))
    t.ok(text.includes('capy-9.9.9-lgpl-sources.tar.gz'), 'where the LGPL source is')
    t.ok(text.includes('https://releases.example/releases/tag/v9.9.9'))
    t.ok(/\[T\d+\] Llama 3.2 Community License/.test(text), "Llama's license goes with Capy")
    t.ok(text.includes('Gemma is provided under and subject to the Gemma Terms of Use'))
  }
)

test('a Linux build lists what its packages add', { skip: isBare }, (t) => {
  const collect = app(t)
  const { problems, notices: made } = collect({ platform: 'linux', arch: 'x64' })
  t.alike(problems, [], "the AppImage maker's license is read from the project, not the pruned app")
  const items = made.sections.find((section) => section.id === 'linux').items
  t.alike(
    items.map((i) => i.id),
    [
      'fixed:apprun',
      'fixed:appimage-runtime',
      'fixed:appimage-musl',
      'fixed:appimage-squashfuse',
      'fixed:appimage-zstd',
      'fixed:appimage-zlib',
      'fixed:appimage-mimalloc',
      'fixed:libatomic1'
    ],
    "the AppImage's AppRun and static runtime with what it carries, and the snap's libatomic1"
  )
  const runtime = items.find((i) => i.id === 'fixed:appimage-runtime')
  t.is(runtime.version, '20251108')
  t.ok(
    made.texts[runtime.texts[0]].text.includes('Copyright (c) 2004-23 probonopd'),
    "the runtime's MIT text with its holder, not the template's"
  )
  const lgpl = made.sections.find((section) => section.id === 'lgpl').items
  const fuse = lgpl.find((item) => item.id === 'lib:libfuse')
  t.ok(fuse, "libfuse, inside the AppImage's runtime, is among the LGPL components")
  t.is(fuse.version, '3.15.0')
  t.is(fuse.license, 'LGPL-2.1-only')
  t.ok(fuse.source.startsWith('capy-9.9.9-lgpl-sources.tar.gz'), 'its source in the tarball')
  t.ok(made.texts[fuse.texts[0]].text.includes('Version 2.1, February 1999'))
  t.absent(
    made.sections.find((s) => s.id === 'electron').items.some((item) => item.name === 'Mantle'),
    'no Mac framework on Linux'
  )
})

test(
  'the build stops at a license it does not know or one Capy does not ship',
  { skip: isBare },
  (t) => {
    const collect = app(t, {
      deps: { none: '1', gpl: '1', lgpl: '1' },
      packages: [
        { name: 'none', json: {} },
        { name: 'gpl', json: { license: 'GPL-3.0-or-later' } },
        { name: 'lgpl', json: { license: 'LGPL-2.1-or-later' } }
      ]
    })
    const { problems } = collect()
    t.ok(problems.some((line) => line.startsWith('none@1.0.0 has no license')))
    t.ok(problems.some((line) => line.startsWith('gpl@1.0.0 is under GPL-3.0-or-later')))
    t.ok(problems.some((line) => line.startsWith('lgpl@1.0.0 is under LGPL-2.1-or-later')))
  }
)

test(
  'a native addon is listed with what it contains, at the version it was read at',
  { skip: isBare },
  (t) => {
    const collect = app(t, {
      deps: { 'bare-zlib': '1', 'bare-new': '1', 'bare-png': '1' },
      packages: [
        { name: 'bare-zlib', json: { license: 'Apache-2.0', version: '1.4.2', addon: true } },
        { name: 'bare-new', json: { license: 'Apache-2.0' }, files: { 'prebuilds/x/a.bare': '' } },
        { name: 'bare-png', json: { license: 'Apache-2.0', version: '9.0.0', addon: true } }
      ]
    })
    const { problems, notices: made } = collect()
    t.ok(problems.some((line) => line.startsWith('bare-new@1.0.0 carries native code')))
    t.ok(problems.some((line) => line.startsWith('bare-png is 9.0.0 here')))
    t.is(problems.length, 2, 'and nothing else')
    const zlib = made.sections
      .find((section) => section.id === 'native')
      .items.find((item) => item.id === 'lib:zlib')
    t.alike(zlib.in, ['bare-png 9.0.0, statically linked', 'bare-zlib 1.4.2, statically linked'])
    t.ok(made.texts[zlib.texts[0]].text.includes('Jean-loup Gailly'), "zlib's own license")
  }
)

test('a part of an addon for some arches is listed only in their builds', { skip: isBare }, (t) => {
  const collect = app(t, {
    deps: { '@qvac/fabric-linux': '1' },
    packages: [
      {
        name: '@qvac/fabric-linux',
        json: { license: 'Apache-2.0', version: '0.40.0', addon: true }
      }
    ]
  })
  const built = (arch) => {
    const { problems, notices: made } = collect({ platform: 'linux', arch })
    t.alike(problems, [], arch + ': libstdc++ under its GCC exception stops nothing')
    return made.sections.find((s) => s.id === 'native').items.map((i) => i.id)
  }
  const x64 = built('x64')
  const arm64 = built('arm64')
  t.ok(x64.includes('lib:ggml-xdna') && x64.includes('lib:mlir-aie'), 'the XDNA backend on x64')
  t.absent(x64.includes('lib:libstdcxx'), 'no CUDA libstdc++ on x64')
  t.ok(arm64.includes('lib:libstdcxx'), "the CUDA backend's libstdc++ on arm64")
  t.absent(arm64.includes('lib:ggml-xdna'), 'no XDNA on arm64')
})

test("an MPL library's source is its file when it has no git", { skip: isBare }, (t) => {
  const collect = app(t, {
    deps: { 'bare-tls': '1' },
    packages: [{ name: 'bare-tls', json: { license: 'Apache-2.0', version: '4.2.2', addon: true } }]
  })
  const { problems, notices: made } = collect()
  t.alike(problems, [])
  const ca = made.sections
    .find((s) => s.id === 'native')
    .items.find((i) => i.id === 'lib:mozilla-ca')
  t.is(ca.source, 'https://curl.se/ca/cacert-2026-12-03.pem')
  t.ok(
    notices.render(made).includes('Source: https://curl.se/ca/cacert-2026-12-03.pem'),
    'in the text'
  )
})

function backdropApp(t, { locked = '0.1.0', manifest = {}, extra = {}, installed = true } = {}) {
  const crypto = require('crypto')
  const LICENSE = 'Apache License\nVersion 2.0, January 2004\n\nCopyright 2026 Ciranda\n'
  const NOTICE =
    '@ciranda/backdrop\nCopyright 2026 Ciranda\n\nThe model: Copyright 2021 Google LLC\n'
  const own = { 'index.js': 'export {}\n', LICENSE, NOTICE }
  const sha = (text) => crypto.createHash('sha256').update(text).digest('hex')
  const files = {}
  for (const [name, text] of Object.entries(own)) files['renderer/vendor/backdrop/' + name] = text
  files['renderer/vendor/backdrop/manifest.json'] = JSON.stringify({
    name: '@ciranda/backdrop',
    version: '0.1.0',
    license: 'Apache-2.0',
    repository: 'github:ciranda-dev/backdrop',
    files: Object.fromEntries(Object.entries(own).map(([name, text]) => [name, sha(text)])),
    ...manifest
  })
  for (const [name, text] of Object.entries(extra)) files['renderer/vendor/backdrop/' + name] = text
  files['package-lock.json'] = JSON.stringify({
    packages: { 'node_modules/@ciranda/backdrop': { version: locked } }
  })
  return app(t, {
    deps: { '@ciranda/backdrop': '^0.1.0' },
    packages: installed
      ? [
          {
            name: '@ciranda/backdrop',
            json: { version: '0.1.0', license: 'Apache-2.0' },
            files: own
          }
        ]
      : [],
    files
  })
}

test(
  'a vendored npm package is listed once, as the package, from the copy that ships',
  { skip: isBare },
  (t) => {
    for (const installed of [true, false]) {
      const { problems, notices: made } = backdropApp(t, { installed })()
      t.alike(problems, [], 'nothing unknown')
      const npm = made.sections.find((section) => section.id === 'npm').items
      const listed = npm.filter((item) => item.name === '@ciranda/backdrop')
      t.is(
        listed.length,
        1,
        installed ? 'once, with node_modules too' : 'once, from the copy alone'
      )
      t.is(listed[0].id, 'npm:@ciranda/backdrop@0.1.0')
      t.is(listed[0].license, 'Apache-2.0')
      t.is(listed[0].url, 'https://github.com/ciranda-dev/backdrop')
      t.ok(listed[0].copyright.includes('Copyright 2026 Ciranda'))
      t.alike(
        listed[0].texts.map((id) => made.texts[id].name),
        ['@ciranda/backdrop LICENSE', '@ciranda/backdrop NOTICE'],
        'its own LICENSE and NOTICE'
      )
      const included = made.sections.find((section) => section.id === 'included')
      t.absent(
        included?.items.some((item) => item.id === 'fixed:ciranda-backdrop'),
        'not again under Included'
      )
    }
  }
)

test(
  'a vendored npm package at another version, or edited by hand, stops the build',
  { skip: isBare },
  (t) => {
    const bumped = backdropApp(t, { locked: '0.1.1' })().problems
    t.ok(
      bumped.some((line) =>
        line.includes('is @ciranda/backdrop 0.1.0 and package-lock.json resolves 0.1.1')
      ),
      'the lock moved on, the copy not vendored again'
    )
    const edited = backdropApp(t, { manifest: { files: { 'index.js': 'f'.repeat(64) } } })()
      .problems
    t.ok(edited.some((line) => line.endsWith('index.js is not the file its manifest.json records')))
    t.ok(edited.some((line) => line.endsWith('LICENSE is not in its manifest.json')))
    const added = backdropApp(t, { extra: { 'lib/new.js': '' } })().problems
    t.alike(added, ['renderer/vendor/backdrop/lib/new.js is not in its manifest.json'])
    const other = backdropApp(t, { manifest: { name: 'backdrop' } })().problems
    t.alike(other, ['renderer/vendor/backdrop has no manifest.json of @ciranda/backdrop'])
  }
)

test('a binary of its own makes a package native too', { skip: isBare }, (t) => {
  const collect = app(t, {
    deps: { 'bare-runtime-darwin-arm64': '1' },
    packages: [
      {
        name: 'bare-runtime-darwin-arm64',
        json: { license: 'Apache-2.0', version: '1.35.0' },
        files: { 'bin/bare': Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0, 0, 1]) }
      }
    ]
  })
  const { problems, notices: made } = collect()
  t.alike(problems, [], 'bare-runtime-* is in native.json at 1.35.0')
  t.ok(
    made.sections.find((section) => section.id === 'native'),
    'its libraries are listed'
  )
})

test(
  "capy-worker's compiled files: the ones native.json records, their libraries listed (1.0.21)",
  { skip: isBare },
  (t) => {
    const wasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
    const collect = app(t, {
      deps: { 'capy-worker': '*' },
      packages: [
        {
          name: 'capy-worker',
          json: { license: 'UNLICENSED', version: '1.0.21' },
          files: {
            'workers/pdfium/capy-pdfium.wasm.js': "module.exports = 'AGFzbQEAAAA='\n",
            'workers/stray.wasm': wasm,
            'workers/main.js': ''
          }
        }
      ]
    })
    const { problems, notices: made } = collect()
    t.alike(
      problems,
      [
        "capy-worker's workers/pdfium/capy-pdfium.wasm.js is compiled code scripts/notices/native.json's worker doesn't record (or records another): read what it contains now, then update its entry",
        "capy-worker's workers/stray.wasm is compiled code scripts/notices/native.json's worker doesn't record (or records another): read what it contains now, then update its entry"
      ],
      'another build than the one recorded, or a compiled file it has no record of, stops the build'
    )
    t.absent(
      made.sections.find((s) => s.id === 'npm')?.items.some((i) => i.name === 'capy-worker'),
      'still no package of a third party'
    )
    const native = made.sections.find((section) => section.id === 'native').items
    for (const id of ['pdfium', 'freetype', 'icu', 'wasi-libc', 'llvm-runtimes-wasm']) {
      const item = native.find((one) => one.id === 'lib:' + id)
      t.ok(item, id + ' is listed')
      t.ok(
        item.in.some((where) =>
          where.startsWith('capy-worker 1.0.21 (its PDF reader, WebAssembly)')
        ),
        id + ': in the worker'
      )
    }
    const freetype = native.find((one) => one.id === 'lib:freetype')
    t.is(freetype.license, 'FTL', 'FreeType under its own license, never the GPL')
    t.ok(made.texts[freetype.texts[0]].text.includes('FreeType'), 'with its text')
  }
)

test(
  'capy-enterprise is not open source: Capy shows its license, and lists what it depends on',
  { skip: isBare },
  (t) => {
    const collect = app(t, {
      packages: [
        {
          name: 'capy-enterprise',
          json: { license: 'SEE LICENSE IN LICENSE', version: '0.1.0' },
          files: {
            LICENSE:
              'Capy Enterprise License\n\nCopyright (c) 2026 Ciranda. All rights reserved.\n',
            'node_modules/protomux-rpc-client/package.json': JSON.stringify({
              name: 'protomux-rpc-client',
              version: '2.4.1',
              license: 'Apache-2.0'
            })
          }
        }
      ]
    })
    const { problems, notices: made } = collect()
    t.alike(problems, [], 'its license stops nothing')
    const own = made.sections.find((s) => s.id === 'capy').items
    const enterprise = own.find((item) => item.id === 'capy-enterprise')
    t.is(enterprise.version, '0.1.0')
    t.is(
      enterprise.note,
      'Capy Enterprise is a commercial extension by Ciranda, under the Capy Enterprise License. It is not open source and the AGPL does not cover it.'
    )
    t.alike(enterprise.copyright, ['Copyright (c) 2026 Ciranda. All rights reserved.'])
    t.ok(made.texts[enterprise.texts[0]].text.startsWith('Capy Enterprise License'))
    const npm = made.sections.find((s) => s.id === 'npm').items
    t.absent(
      npm.some((item) => item.name === 'capy-enterprise'),
      'not a third party'
    )
    t.ok(
      npm.some((item) => item.name === 'protomux-rpc-client' && item.license === 'Apache-2.0'),
      'its dependency is'
    )
    const unlicensed = app(t, {
      packages: [{ name: 'capy-enterprise', json: { license: 'SEE LICENSE IN LICENSE' } }]
    })().problems
    t.alike(unlicensed, ['capy-enterprise@1.0.0 has no LICENSE'], 'never without its license')
  }
)

test('this checkout ships nothing unknown (npm run notices)', { skip: isBare }, (t) => {
  const { problems, notices: made } = notices.collect()
  t.alike(problems, [], problems.join('\n') || 'nothing unknown')
  const npm = made.sections.find((section) => section.id === 'npm').items
  t.ok(npm.length > 100, npm.length + ' npm packages')
  t.absent(
    npm.some((item) => item.name === 'capy-worker'),
    "Capy's own worker is Capy, not a third party"
  )
  t.absent(
    npm.some((item) => item.name === 'electron' || item.name === 'brittle'),
    'no development package'
  )
  t.is(
    npm.filter((item) => item.name === '@ciranda/backdrop').length,
    1,
    '@ciranda/backdrop once, from its copy in renderer/vendor/backdrop'
  )
  const lgpl = made.sections.find((section) => section.id === 'lgpl').items.map((item) => item.name)
  for (const name of ['FFmpeg', 'libheif', 'libde265', 'libexif']) {
    t.ok(lgpl.includes(name), name + ' is among the LGPL libraries')
  }
})
