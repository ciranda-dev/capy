// For the maintainer, when an addon's libraries change (scripts/notices/native.json, fixed.json):
// saves each library's own license files, at the version native.json names, under
// scripts/notices/native/<id>/, and resvg's Rust crates with theirs (cargo tree on resvg's C API at
// its tag, the license files taken from Cargo's registry). The files are committed, so building
// Capy reads them and never goes online; this is the one step that does, and it runs nowhere but
// a developer's computer (curl, git and cargo, with the addresses native.json and fixed.json hold).
//
//   node scripts/notices-fetch.js            what's missing
//   node scripts/notices-fetch.js --all      everything again
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')

const DATA = path.join(__dirname, 'notices')
const FILES = path.join(DATA, 'native')
const all = process.argv.includes('--all')

const native = JSON.parse(fs.readFileSync(path.join(DATA, 'native.json'), 'utf8'))
const fixed = JSON.parse(fs.readFileSync(path.join(DATA, 'fixed.json'), 'utf8'))

const entries = [
  ...Object.entries(native.libraries),
  ...fixed.electron.filter((entry) => entry.files).map((entry) => [entry.id, entry])
]

let fetched = 0
for (const [id, lib] of entries) {
  for (const [name, spec] of Object.entries(lib.files || {})) {
    const file = path.join(FILES, id, name.replace(/[^A-Za-z0-9._-]+/g, '_'))
    if (!all && fs.existsSync(file)) continue
    const { url, lines, base64 } = typeof spec === 'string' ? { url: spec } : spec
    let text = download(url)
    // Gitiles (googlesource.com) serves a file's raw text only as base64 (?format=TEXT)
    if (base64) text = Buffer.from(text, 'base64').toString('utf8')
    if (lines) {
      text =
        text
          .split('\n')
          .slice(lines[0] - 1, lines[1])
          .join('\n') + '\n'
    }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
    fetched++
    console.log('saved', path.relative(process.cwd(), file))
  }
  if (lib.crates) crates(id, lib)
}
console.log(fetched ? `${fetched} file(s) saved` : 'Nothing missing')

function download(url) {
  return execFileSync('curl', ['-sSfL', '--max-time', '60', url], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
}

// resvg's crates: the normal dependencies of its C API on every target, each with the license
// files Cargo downloaded for it (the one license Capy takes them under when they offer several)
function crates(id, lib) {
  const list = path.join(FILES, id, 'crates.json')
  if (!all && fs.existsSync(list)) return
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-crates-'))
  try {
    execFileSync('git', ['clone', '-q', '--depth', '1', '--branch', lib.ref, lib.git, work], {
      stdio: 'inherit'
    })
    const tree = execFileSync(
      'cargo',
      [
        'tree',
        '--manifest-path',
        path.join(work, lib.crates),
        '-e',
        'normal',
        '--target',
        'all',
        '--prefix',
        'none',
        '--locked',
        '--format',
        '{p}|{l}|{r}'
      ],
      { cwd: work, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
    )
    const registry = registryDir()
    const out = []
    const dest = path.join(FILES, id, 'crates')
    fs.rmSync(dest, { recursive: true, force: true })
    for (const line of new Set(tree.split('\n').map((l) => l.replace(/ \(\*\)$/, '').trim()))) {
      const [what, license, repository] = line.split('|')
      if (!what || what.includes('(/')) continue // resvg's own crates: its LICENSE-MIT covers them
      const [name, v] = what.split(' ')
      const version = v.replace(/^v/, '')
      const dir = path.join(registry, name + '-' + version)
      const files = fs
        .readdirSync(dir)
        .filter((file) => /^(licen[cs]e|copying|unlicense|notice)/i.test(file))
      const { elected, pick } = pickFiles(files, license.replace(/\//g, ' OR '))
      for (const file of pick) {
        fs.mkdirSync(path.join(dest, name + '-' + version), { recursive: true })
        fs.copyFileSync(path.join(dir, file), path.join(dest, name + '-' + version, file))
      }
      out.push({
        name,
        version,
        license: license.replace(/\//g, ' OR '),
        elected,
        repository: repository || '',
        files: pick.map((file) => name + '-' + version + '/' + file)
      })
    }
    out.sort((a, b) => (a.name < b.name ? -1 : 1))
    fs.writeFileSync(list, JSON.stringify(out, null, 2) + '\n')
    console.log(`saved ${out.length} crates of ${lib.name} ${lib.version}`)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

// The license a crate is taken under and its files: MIT's when it's offered among others and has
// a file of its own, else the license as it is with every license file there is
function pickFiles(files, license) {
  const offers = license.split(/\s+OR\s+/).map((one) => one.trim())
  if (offers.length > 1 && offers.includes('MIT')) {
    const mit = files.filter((file) => /mit/i.test(file))
    if (mit.length) return { elected: 'MIT', pick: mit }
  }
  return { elected: license, pick: files }
}

function registryDir() {
  const base = path.join(
    process.env.CARGO_HOME || path.join(os.homedir(), '.cargo'),
    'registry',
    'src'
  )
  const index = fs.readdirSync(base).find((name) => name.startsWith('index.crates.io-'))
  return path.join(base, index)
}
