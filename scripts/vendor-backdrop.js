const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const NAME = '@ciranda/backdrop'
const ROOT = path.join(__dirname, '..')
const TARGET = path.join(ROOT, 'renderer', 'vendor', 'backdrop')
const MANIFEST = path.join(TARGET, 'manifest.json')
const INSTALLED = path.join(ROOT, 'node_modules', '@ciranda', 'backdrop')

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function readJSON(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function walk(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(file, base, out)
    else if (entry.isFile()) out.push(path.relative(base, file).split(path.sep).join('/'))
  }
  return out.sort()
}

function published(from, list) {
  const out = []
  for (const item of list) {
    if (item === 'README.md') continue
    const star = item.match(/^(.*)\/\*(\.\w+)$/)
    if (star) {
      for (const name of fs.readdirSync(path.join(from, star[1])).sort()) {
        if (name.endsWith(star[2])) out.push(star[1] + '/' + name)
      }
    } else if (fs.statSync(path.join(from, item)).isDirectory()) {
      out.push(...walk(path.join(from, item)).map((name) => item.replace(/\/$/, '') + '/' + name))
    } else {
      out.push(item)
    }
  }
  return out
}

function wanted() {
  const app = readJSON(path.join(ROOT, 'package.json')) || {}
  const lock = readJSON(path.join(ROOT, 'package-lock.json'))
  return {
    version: app.dependencies?.[NAME] || null,
    locked: lock?.packages?.['node_modules/' + NAME] || null
  }
}

function check() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'))
  const problems = []
  const listed = Object.keys(manifest.files)
  for (const name of listed) {
    const file = path.join(TARGET, name)
    if (!fs.existsSync(file)) problems.push('missing ' + name)
    else if (sha256(file) !== manifest.files[name]) problems.push('changed ' + name)
  }
  for (const name of walk(TARGET)) {
    if (name !== 'manifest.json' && !listed.includes(name)) {
      problems.push('not in the manifest ' + name)
    }
  }
  const { version, locked } = wanted()
  if (manifest.name !== NAME) problems.push('the manifest is of ' + manifest.name + ', not ' + NAME)
  if (manifest.version !== version) {
    problems.push(
      'vendored at ' + manifest.version + ' while package.json depends on ' + (version || 'none')
    )
  }
  if (locked && manifest.integrity !== locked.integrity) {
    problems.push(
      manifest.integrity
        ? 'vendored from another tarball than package-lock.json names'
        : 'vendored from a local checkout, not from the npm package'
    )
  }
  const pkg = readJSON(path.join(INSTALLED, 'package.json'))
  if (pkg) {
    if (pkg.version !== manifest.version) {
      problems.push('node_modules has ' + NAME + ' ' + pkg.version + ': run npm ci')
    } else {
      const files = published(INSTALLED, pkg.files)
      for (const name of files) {
        if (manifest.files[name] !== sha256(path.join(INSTALLED, name))) {
          problems.push('not the npm package’s ' + name)
        }
      }
      for (const name of listed) {
        if (!files.includes(name)) problems.push('not in the npm package ' + name)
      }
    }
  }
  return { manifest, problems }
}

function vendor(from) {
  const pkg = readJSON(path.join(from, 'package.json'))
  if (pkg?.name !== NAME) throw new Error(from + ' is not ' + NAME)
  let integrity = null
  if (path.resolve(from) === path.resolve(INSTALLED)) {
    const { version, locked } = wanted()
    if (pkg.version !== version || locked?.version !== version) {
      throw new Error(
        'node_modules has ' +
          NAME +
          ' ' +
          pkg.version +
          ' and package.json depends on ' +
          version +
          ': run npm ci first'
      )
    }
    integrity = locked.integrity
  }
  fs.rmSync(TARGET, { recursive: true, force: true })
  const files = {}
  for (const name of published(from, pkg.files)) {
    const to = path.join(TARGET, name)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.copyFileSync(path.join(from, name), to)
    files[name] = sha256(to)
  }
  const manifest = {
    about:
      'Vendored by scripts/vendor-backdrop.js from the npm package @ciranda/backdrop (node_modules/@ciranda/backdrop); do not edit these files here: change the module, publish it, bump package.json and vendor it again.',
    name: pkg.name,
    version: pkg.version,
    license: pkg.license,
    repository: pkg.repository,
    ...(integrity ? { integrity } : {}),
    files
  }
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n')
  return manifest
}

module.exports = { check, TARGET }

if (require.main === module) {
  const args = process.argv.slice(2)
  if (args.includes('--check')) {
    const { manifest, problems } = check()
    if (problems.length) {
      console.error('renderer/vendor/backdrop: ' + problems.join(', '))
      process.exit(1)
    }
    console.log(
      manifest.name +
        ' ' +
        manifest.version +
        ': ' +
        Object.keys(manifest.files).length +
        ' files as recorded, the npm package’s'
    )
  } else {
    const at = args.indexOf('--from')
    const from = at >= 0 ? path.resolve(args[at + 1]) : INSTALLED
    const manifest = vendor(from)
    console.log(
      'vendored ' +
        manifest.name +
        ' ' +
        manifest.version +
        (manifest.integrity ? ' from npm' : ' from ' + from) +
        ' (' +
        Object.keys(manifest.files).length +
        ' files)'
    )
  }
}
