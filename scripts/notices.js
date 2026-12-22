const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const {
  parse,
  idsOf,
  partProblem,
  forbidden,
  allowed,
  elect,
  licenseOf
} = require('./notices-licenses')
const {
  installed,
  production,
  isNative,
  compiledFiles,
  licenseFiles,
  fileName,
  copyrightLines,
  authorOf,
  repositoryOf,
  addonOf,
  unique,
  readJSON,
  readText
} = require('./notices-files')
const { included, withHolder, fixedItem } = require('./notices-included')

const ROOT = path.join(__dirname, '..')

const DATA = path.join(__dirname, 'notices')

const TEXTS = path.join(DATA, 'texts')

const FILES = path.join(DATA, 'native')

const STANDARD = new Set(
  fs
    .readdirSync(TEXTS)
    .filter((name) => name.endsWith('.txt'))
    .map((name) => name.slice(0, -4))
)

const NAMES = {
  'Apache-2.0': 'Apache License 2.0',
  MIT: 'MIT License',
  ISC: 'ISC License',
  'BSD-2-Clause': 'BSD 2-Clause License',
  'BSD-3-Clause': 'BSD 3-Clause License',
  'BSD-3-Clause-Clear': 'BSD 3-Clause Clear License',
  '0BSD': 'BSD Zero Clause License',
  Unlicense: 'The Unlicense',
  'CC0-1.0': 'Creative Commons Zero 1.0',
  Zlib: 'zlib License',
  'libpng-2.0': 'PNG Reference Library License 2',
  IJG: 'Independent JPEG Group License',
  libtiff: 'libtiff License',
  'LGPL-2.1-or-later': 'GNU Lesser General Public License 2.1',
  'LGPL-2.1-only': 'GNU Lesser General Public License 2.1',
  'LGPL-3.0-or-later': 'GNU Lesser General Public License 3.0 (with the GNU GPL 3.0 it builds on)',
  'GPL-3.0-or-later': 'GNU General Public License 3.0',
  'MPL-2.0': 'Mozilla Public License 2.0',
  'OFL-1.1': 'SIL Open Font License 1.1',
  'Unicode-3.0': 'Unicode License v3',
  FTL: 'FreeType License',
  'BSL-1.0': 'Boost Software License 1.0',
  'CC-BY-4.0': 'Creative Commons Attribution 4.0',
  'LLVM-exception': 'LLVM Exception',
  'GCC-exception-3.1': 'GCC Runtime Library Exception 3.1',
  'BlueOak-1.0.0': 'Blue Oak Model License 1.0.0',
  'Python-2.0': 'Python License 2.0',
  'LicenseRef-MSVC-Redistributable': 'Microsoft Visual C++ Redistributable license terms',
  'LicenseRef-NVIDIA-CUDA-EULA': 'NVIDIA CUDA Toolkit End User License Agreement',
  'Llama-3.2-Community-License': 'Llama 3.2 Community License',
  'Llama-3.2-Acceptable-Use-Policy': 'Llama 3.2 Acceptable Use Policy',
  'Gemma-Terms-of-Use': 'Gemma Terms of Use',
  'Gemma-Prohibited-Use-Policy': 'Gemma Prohibited Use Policy',
  'QVAC-Model-Use-Restrictions': 'QVAC model use restrictions',
  'OpenAI-Whisper-MIT': 'MIT License (Whisper, OpenAI)',
  'Silero-VAD-MIT': 'MIT License (Silero VAD)'
}

const SECTIONS = [
  'capy',
  'lgpl',
  'electron',
  'native',
  'linux',
  'npm',
  'code',
  'fonts',
  'data',
  'included',
  'models'
]

const TITLES = {
  capy: 'Capy',
  lgpl: 'LGPL components and their source',
  electron: 'Electron and Chromium',
  native: 'Native libraries inside the addons',
  linux: 'Linux packages',
  npm: 'npm packages',
  code: 'Templates and ported code',
  fonts: 'Fonts',
  data: 'Data',
  included: 'Included with Capy: code, models and pictures',
  models: 'AI models (downloaded, not included)'
}

function collect({
  root = ROOT,
  modules = null,
  platform = process.platform,
  arch = process.arch,
  electronDir = null
} = {}) {
  const app = readJSON(path.join(root, 'package.json'))
  const problems = []
  const texts = new Map()
  const sections = Object.fromEntries(SECTIONS.map((id) => [id, []]))
  const native = readJSON(path.join(DATA, 'native.json'))
  const fixed = readJSON(path.join(DATA, 'fixed.json'))
  const models = readJSON(path.join(DATA, 'models.json'))
  const version = app.version
  const releases = String(app.capy?.releases || '').replace(/\/+$/, '')
  const tarball = 'capy-' + version + '-lgpl-sources.tar.gz'
  const sourceAt = releases ? releases + '/tag/v' + version : ''

  const addText = (text, name) => {
    const clean = String(text).replace(/\r\n/g, '\n').trim() + '\n'
    const id = 't' + crypto.createHash('sha256').update(clean).digest('hex').slice(0, 12)
    if (!texts.has(id)) texts.set(id, { name, text: clean })
    return id
  }
  const standard = (id, holder) => {
    if (!STANDARD.has(id)) {
      problems.push(`no text for the license ${id} in scripts/notices/texts/`)
      return null
    }
    let text = fs.readFileSync(path.join(TEXTS, id + '.txt'), 'utf8')
    if (holder) text = withHolder(text, holder)
    return addText(text, NAMES[id] || id)
  }

  const capyLicense = readText(path.join(root, 'LICENSE'))
  sections.capy.push({
    id: 'capy',
    name: 'Capy',
    version,
    license: 'AGPL-3.0-only',
    copyright: ['Copyright © 2026 Ciranda'],
    url: repositoryOf(app, fixed.hosts) || app.capy?.site || '',
    texts: capyLicense ? [addText(capyLicense, 'Capy license')] : []
  })

  const copied = new Set((fixed.included || []).map((entry) => entry.npm).filter(Boolean))
  // .github/scripts/install-enterprise.sh installs capy-enterprise with --no-save
  const shipped = modules ? installed(modules) : production(root, ['capy-enterprise'])
  const packages = shipped
    .filter(
      ({ pkg }) =>
        pkg.name !== app.name &&
        pkg.name !== 'capy-worker' &&
        pkg.name !== 'capy-enterprise' &&
        !copied.has(pkg.name)
    )
    .sort((a, b) => (a.pkg.name < b.pkg.name ? -1 : a.pkg.name > b.pkg.name ? 1 : 0))
  const enterprise = shipped.find(({ pkg }) => pkg.name === 'capy-enterprise')
  if (enterprise) {
    const text = readText(path.join(enterprise.dir, 'LICENSE'))
    sections.capy.push({
      id: 'capy-enterprise',
      name: 'Capy Enterprise',
      version: enterprise.pkg.version,
      license: 'Capy Enterprise License',
      copyright: copyrightLines(text),
      url: '',
      note: 'Capy Enterprise is a commercial extension by Ciranda, under the Capy Enterprise License. It is not open source and the AGPL does not cover it.',
      texts: text ? [addText(text, 'Capy Enterprise License')] : []
    })
    if (!text) problems.push(`capy-enterprise@${enterprise.pkg.version} has no LICENSE`)
  }
  const libraries = new Map()
  const use = (part, where) => {
    const odd = partProblem(part)
    if (odd) {
      problems.push(`native.json: ${where.split(' ')[0]} ${odd}`)
      return
    }
    if (part.platforms && !part.platforms.includes(platform)) return
    if (part.arches && !part.arches.includes(arch)) return
    if (!native.libraries[part.lib]) {
      problems.push(
        `native.json: ${where.split(' ')[0]} names ${part.lib}, which isn't one of its libraries`
      )
      return
    }
    if (!libraries.has(part.lib)) libraries.set(part.lib, { in: [] })
    const linking = part.linking ? ', ' + part.linking + 'ally linked' : ''
    const note = part.note ? ' (' + part.note + ')' : ''
    libraries.get(part.lib).in.push(`${where}${linking}${note}`)
  }
  const worker = shipped.find(({ pkg }) => pkg.name === 'capy-worker')
  if (worker) {
    const recorded = native.worker?.files || {}
    for (const file of compiledFiles(worker.dir)) {
      const rel = path.relative(worker.dir, file).split(path.sep).join('/')
      const sum = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
      if (recorded[rel] !== sum) {
        problems.push(
          `capy-worker's ${rel} is compiled code scripts/notices/native.json's worker doesn't record (or records another): read what it contains now, then update its entry`
        )
      }
    }
    for (const part of native.worker?.contains || []) {
      use(part, `capy-worker ${worker.pkg.version} (its PDF reader, WebAssembly)`)
    }
  }
  for (const { dir, pkg } of packages) {
    const expression = licenseOf(pkg)
    const tree = expression ? parse(expression) : null
    if (!tree) problems.push(`${pkg.name}@${pkg.version} has no license in its package.json`)
    else if (!allowed(tree)) {
      problems.push(`${pkg.name}@${pkg.version} is under ${expression}, which Capy doesn't ship`)
    }
    const files = licenseFiles(dir)
    const ids = files.map(({ name, text }) => addText(text, pkg.name + ' ' + name))
    const holder = authorOf(pkg)
    const owner = holder || 'the authors of ' + pkg.name
    if (!files.some((file) => !/^notice/i.test(file.name)) && tree) {
      const id = standard(elect(tree), owner)
      if (id) ids.unshift(id)
    }
    const lines = files.flatMap((file) => copyrightLines(file.text))
    sections.npm.push({
      id: 'npm:' + pkg.name + '@' + pkg.version,
      name: pkg.name,
      version: pkg.version,
      license: expression || 'UNKNOWN',
      copyright: unique(lines.length ? lines : ['Copyright (c) ' + owner]).slice(0, 6),
      url: repositoryOf(pkg, fixed.hosts),
      texts: unique(ids)
    })
    if (!isNative(dir, pkg)) continue
    const entry = addonOf(native.addons, pkg.name)
    if (!entry) {
      problems.push(
        `${pkg.name}@${pkg.version} carries native code and isn't in scripts/notices/native.json: read its CMakeLists.txt and cmake/ports, then list what it contains`
      )
      continue
    }
    if (entry.version !== pkg.version) {
      problems.push(
        `${pkg.name} is ${pkg.version} here and scripts/notices/native.json was read at ${entry.version}: check what it contains now, then update its entry`
      )
    }
    for (const part of entry.contains) use(part, `${pkg.name} ${pkg.version}`)
  }
  for (const [id, used] of [...libraries].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const lib = native.libraries[id]
    const tree = parse(lib.license)
    if (forbidden(tree)) problems.push(`native.json: ${lib.name} is under ${lib.license}`)
    const ids = savedFiles(id, lib.files, problems).map(({ name, text }) =>
      addText(text, lib.name + ' ' + name)
    )
    if (!ids.length) {
      for (const one of idsOf(tree)) {
        const text = standard(one, lib.copyright)
        if (text) ids.push(text)
      }
    }
    const item = {
      id: 'lib:' + id,
      name: lib.name,
      version: lib.version || '',
      license: lib.elected ? lib.elected + ' (offered: ' + lib.license + ')' : lib.license,
      copyright: unique([
        ...(lib.copyright ? [lib.copyright] : []),
        ...savedFiles(id, lib.files, []).flatMap((file) => copyrightLines(file.text))
      ]).slice(0, 6),
      url: lib.url || '',
      in: used.in,
      note: lib.note || '',
      texts: unique(ids)
    }
    if (lib.lgpl) {
      item.source = sourceAt ? `${tarball}, at ${sourceAt}` : tarball
      sections.lgpl.push(item)
    } else {
      if (lib.mpl) item.source = lib.source || lib.git + ' at ' + lib.ref
      sections.native.push(item)
    }
    if (lib.crates) {
      const crates = readJSON(path.join(FILES, id, 'crates.json'))
      if (!crates) {
        problems.push(`no scripts/notices/native/${id}/crates.json: run scripts/notices-fetch.js`)
      }
      for (const crate of crates || []) {
        const tree = parse(crate.license)
        if (!allowed(tree)) problems.push(`the crate ${crate.name} is under ${crate.license}`)
        const files = (crate.files || []).map((file) => ({
          name: path.basename(file),
          text: readText(path.join(FILES, id, 'crates', file))
        }))
        const taken = crate.elected || elect(tree)
        sections.native.push({
          id: 'crate:' + crate.name + '@' + crate.version,
          name: crate.name + ' (Rust crate)',
          version: crate.version,
          license:
            taken === crate.license ? crate.license : taken + ' (offered: ' + crate.license + ')',
          copyright: unique(files.flatMap((file) => copyrightLines(file.text))).slice(0, 4),
          url: crate.repository || '',
          in: used.in.map((place) => place.replace(/,.*$/, '') + ', inside resvg'),
          texts: files.length
            ? files.map((file) => addText(file.text, crate.name + ' ' + file.name))
            : [standard(elect(tree))].filter(Boolean)
        })
      }
    }
  }

  const electronPkg = readJSON(
    path.join(electronDir || path.join(root, 'node_modules', 'electron'), 'package.json')
  )
  const electronVersion = electronPkg?.version || ''
  for (const entry of fixed.lgpl) {
    if (entry.platforms && !entry.platforms.includes(platform)) continue
    sections.lgpl.push({
      ...fixedItem(entry, [standard(entry.license)].filter(Boolean)),
      id: 'lib:' + entry.id,
      version: entry.version || (electronVersion ? 'as in Electron ' + electronVersion : ''),
      in: entry.in,
      source: sourceAt ? `${tarball}, at ${sourceAt}` : tarball
    })
  }

  for (const entry of fixed.electron) {
    if (entry.platforms && !entry.platforms.includes(platform)) continue
    const ids = []
    if (entry.electron) {
      const text = readText(
        path.join(
          electronDir || path.join(root, 'node_modules', 'electron'),
          'dist',
          entry.electron
        )
      )
      if (text) ids.push(addText(text, entry.name + ' LICENSE'))
      else problems.push(`no ${entry.name} ${entry.electron} in node_modules/electron/dist`)
    }
    for (const file of savedFiles(entry.id, entry.files, problems)) {
      ids.push(addText(file.text, entry.name + ' ' + file.name))
    }
    sections.electron.push(
      fixedItem(entry, ids, entry.id === 'electron' ? electronVersion : '', texts)
    )
  }

  if (platform === 'linux') {
    for (const entry of fixed.linux) {
      const ids = []
      if (entry.module) {
        const text = readText(path.join(ROOT, 'node_modules', entry.module))
        if (text) ids.push(addText(text, entry.name + ' LICENSE'))
        else problems.push(`no node_modules/${entry.module}`)
      }
      for (const id of idsOf(parse(entry.license))) {
        if (!ids.length || id.endsWith('exception-3.1') || id.startsWith('GPL')) {
          const text = standard(id, entry.copyright)
          if (text) ids.push(text)
        }
      }
      sections.linux.push(fixedItem(entry, unique(ids)))
    }
  }

  for (const [section, list] of [
    ['code', fixed.code],
    ['fonts', fixed.fonts],
    ['data', fixed.data]
  ]) {
    for (const entry of list) {
      const ids = []
      if (entry.text) ids.push(addText(entry.text, entry.name))
      if (entry.local) {
        const text = readText(path.join(root, entry.local))
        if (text) ids.push(addText(text, entry.name + ' license'))
        else problems.push(`no ${entry.local}`)
      }
      if (!ids.length && entry.license !== 'NONE') {
        const text = standard(entry.license, entry.copyright)
        if (text) ids.push(text)
      }
      sections[section].push(fixedItem(entry, ids))
    }
  }

  included(root, fixed.included || [], {
    hosts: fixed.hosts,
    sections,
    problems,
    addText,
    standard
  })
  sections.npm.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

  const restrictions = standard(models.restrictions.text.replace(/\.txt$/, ''))
  for (const model of models.models) {
    const ids = model.texts.map((file) => standard(file.replace(/\.txt$/, '')))
    sections.models.push({
      id: 'model:' + model.ids[0],
      models: model.ids,
      name: model.name,
      by: model.by,
      license: model.licenseName,
      copyright: model.copyright ? [model.copyright] : [],
      url: model.url,
      builtWith: model.builtWith || '',
      notice: model.notice || '',
      note: model.attribution,
      consent: model.consent === true,
      texts: [...ids.filter(Boolean), restrictions]
    })
  }

  return {
    problems,
    notices: {
      app: {
        name: app.productName || app.name,
        version,
        holder: 'Ciranda',
        platform,
        arch,
        releases,
        sourceAt,
        tarball,
        site: app.capy?.site || ''
      },
      sections: SECTIONS.map((id) => ({ id, title: TITLES[id], items: sections[id] })).filter(
        (section) => section.items.length
      ),
      texts: Object.fromEntries(texts)
    }
  }
}

function render({ app, sections, texts }) {
  const labels = new Map(Object.keys(texts).map((id, i) => [id, 'T' + (i + 1)]))
  const rule = (char, length = 78) => char.repeat(length)
  const out = []
  const header = `THIRD-PARTY NOTICES · ${app.name} ${app.version} (${app.platform}-${app.arch})`
  out.push(header, rule('='), '')
  out.push(
    `${app.name} is open-source software, Copyright © 2026 ${app.holder}, under the GNU Affero`,
    'General Public License v3.0 only (LICENSE, next to this file).',
    'It includes the open-source components below, each under its own license.',
    `${app.name}'s license covers ${app.name}'s own code and does not limit the rights those`,
    'licenses give you.',
    '',
    'This software uses libraries from the FFmpeg project under the LGPLv2.1.',
    'The source code of every LGPL component in this version, with how each was built',
    `(configure lines and patches), is ${app.tarball}` + (app.sourceAt ? ',' : '.'),
    ...(app.sourceAt ? [`attached to this version's release: ${app.sourceAt}`] : []),
    '',
    "The AI models are not part of Capy: each downloads from QVAC's model registry when",
    'you ask for it, under its own license (section "AI models").',
    '',
    'Contents'
  )
  sections.forEach((section, i) => out.push(`  ${i + 1}. ${section.title}`))
  out.push(`  ${sections.length + 1}. License texts`, '')
  sections.forEach((section, i) => {
    out.push(rule('='), `${i + 1}. ${section.title}`, rule('='), '')
    for (const item of section.items) {
      out.push(item.version ? `${item.name} ${item.version}` : item.name)
      if (item.by) out.push(`  By: ${item.by}`)
      out.push(`  License: ${item.license}`)
      if (item.builtWith) out.push(`  ${item.builtWith}`)
      for (const line of item.copyright || []) out.push(`  ${line}`)
      if (item.url) out.push(`  Home: ${item.url}`)
      for (const place of item.in || []) out.push(`  In: ${place}`)
      if (item.source) out.push(`  Source: ${item.source}`)
      if (item.notice) out.push(`  Notice: ${item.notice}`)
      if (item.note) {
        out.push(...wrap(item.note, 76).map((line, n) => (n ? '        ' : '  Note: ') + line))
      }
      if (item.texts?.length) {
        out.push(
          '  Texts: ' + item.texts.map((id) => `[${labels.get(id)}] ${texts[id].name}`).join('; ')
        )
      }
      out.push('')
    }
  })
  out.push(rule('='), `${sections.length + 1}. License texts`, rule('='), '')
  for (const [id, { name, text }] of Object.entries(texts)) {
    out.push(`[${labels.get(id)}] ${name}`, rule('-'), text, '')
  }
  return out.join('\n')
}

function wrap(text, width) {
  const lines = []
  let line = ''
  for (const word of String(text).split(/\s+/)) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line)
      line = word
    } else line = line ? line + ' ' + word : word
  }
  if (line) lines.push(line)
  return lines
}

function write(buildPath, { platform = process.platform, arch = process.arch } = {}) {
  const { problems, notices } = collect({
    root: buildPath,
    modules: path.join(buildPath, 'node_modules'),
    platform,
    arch,
    electronDir: path.join(ROOT, 'node_modules', 'electron')
  })
  if (problems.length) {
    throw new Error('Third-party notices:\n  ' + problems.join('\n  '))
  }
  fs.writeFileSync(path.join(buildPath, 'THIRD-PARTY-NOTICES.txt'), render(notices))
  fs.writeFileSync(path.join(buildPath, 'licenses.json'), JSON.stringify(notices))
  return notices
}

function savedFiles(id, files, problems) {
  const out = []
  for (const name of Object.keys(files || {})) {
    const text = readText(path.join(FILES, id, fileName(name)))
    if (text) {
      out.push({ name, text })
    } else {
      problems.push(
        `no scripts/notices/native/${id}/${fileName(name)}: run scripts/notices-fetch.js`
      )
    }
  }
  return out
}

module.exports = { collect, render, write, parse, allowed, elect, forbidden, partProblem }

if (require.main === module) {
  const args = process.argv.slice(2)
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null
  const { problems, notices } = collect()
  const count = notices.sections.reduce((sum, section) => sum + section.items.length, 0)
  if (problems.length) {
    console.error(
      'Third-party notices: ' + problems.length + ' problem(s)\n  ' + problems.join('\n  ')
    )
    process.exitCode = 1
  } else {
    console.log(
      `Third-party notices: ${count} components, ${Object.keys(notices.texts).length} texts, nothing unknown`
    )
  }
  if (out) {
    fs.mkdirSync(out, { recursive: true })
    fs.writeFileSync(path.join(out, 'THIRD-PARTY-NOTICES.txt'), render(notices))
    fs.writeFileSync(path.join(out, 'licenses.json'), JSON.stringify(notices))
    console.log('Written to ' + out)
  }
}
