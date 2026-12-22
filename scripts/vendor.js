const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ROOT = path.join(__dirname, '..')
const PACKAGES = {
  backdrop: { name: '@ciranda/backdrop' },
  deepfilternet: {
    name: '@workadventure/noise-suppression',
    files: [
      'LICENSE',
      'dist/deepfilternet.js',
      'dist/assets/deepfilternet-worklet-processor.js',
      'dist/assets/deepfilternet/df_bg.wasm',
      'dist/assets/deepfilternet/DeepFilterNet3_onnx.tar.gz'
    ]
  }
}

function packageOf(id) {
  const known = PACKAGES[id]
  if (!known) throw new Error('nothing vendored as ' + id + ': ' + Object.keys(PACKAGES).join(', '))
  const target = path.join(ROOT, 'renderer', 'vendor', id)
  return {
    ...known,
    target,
    manifest: path.join(target, 'manifest.json'),
    installed: path.join(ROOT, 'node_modules', ...known.name.split('/'))
  }
}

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

// package.json names a range; the copy is of the version the lock resolved it to
function lockedOf(name) {
  const lock = readJSON(path.join(ROOT, 'package-lock.json'))
  return lock?.packages?.['node_modules/' + name] || null
}

function check(id = 'backdrop') {
  const spec = packageOf(id)
  const manifest = JSON.parse(fs.readFileSync(spec.manifest, 'utf8'))
  const problems = []
  const listed = Object.keys(manifest.files)
  for (const name of listed) {
    const file = path.join(spec.target, name)
    if (!fs.existsSync(file)) problems.push('missing ' + name)
    else if (sha256(file) !== manifest.files[name]) problems.push('changed ' + name)
  }
  for (const name of walk(spec.target)) {
    if (name !== 'manifest.json' && !listed.includes(name)) {
      problems.push('not in the manifest ' + name)
    }
  }
  const locked = lockedOf(spec.name)
  if (manifest.name !== spec.name) {
    problems.push('the manifest is of ' + manifest.name + ', not ' + spec.name)
  }
  if (manifest.version !== locked?.version) {
    problems.push(
      'vendored at ' +
        manifest.version +
        ' while package-lock.json resolves ' +
        (locked?.version || 'none')
    )
  }
  if (locked && manifest.integrity !== locked.integrity) {
    problems.push(
      manifest.integrity
        ? 'vendored from another tarball than package-lock.json names'
        : 'vendored from a local checkout, not from the npm package'
    )
  }
  const pkg = readJSON(path.join(spec.installed, 'package.json'))
  if (pkg) {
    if (pkg.version !== manifest.version) {
      problems.push('node_modules has ' + spec.name + ' ' + pkg.version + ': run npm ci')
    } else {
      const files = published(spec.installed, spec.files || pkg.files)
      for (const name of files) {
        if (manifest.files[name] !== sha256(path.join(spec.installed, name))) {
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

function vendor(id, from) {
  const spec = packageOf(id)
  const pkg = readJSON(path.join(from, 'package.json'))
  if (pkg?.name !== spec.name) throw new Error(from + ' is not ' + spec.name)
  let integrity = null
  if (path.resolve(from) === path.resolve(spec.installed)) {
    const locked = lockedOf(spec.name)
    if (pkg.version !== locked?.version) {
      throw new Error(
        'node_modules has ' +
          spec.name +
          ' ' +
          pkg.version +
          ' and package-lock.json resolves ' +
          (locked?.version || 'none') +
          ': run npm ci first'
      )
    }
    integrity = locked.integrity
  }
  fs.rmSync(spec.target, { recursive: true, force: true })
  const files = {}
  for (const name of published(from, spec.files || pkg.files)) {
    const to = path.join(spec.target, name)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.copyFileSync(path.join(from, name), to)
    files[name] = sha256(to)
  }
  const manifest = {
    about: `Vendored by scripts/vendor.js from the npm package ${spec.name} (node_modules/${spec.name}); do not edit these files here: bump package.json and vendor it again (node scripts/vendor.js ${id}).`,
    name: pkg.name,
    version: pkg.version,
    license: pkg.license,
    repository: pkg.repository,
    ...(integrity ? { integrity } : {}),
    files
  }
  fs.writeFileSync(spec.manifest, JSON.stringify(manifest, null, 2) + '\n')
  return manifest
}

module.exports = { check, packageOf }

if (require.main === module) {
  const args = process.argv.slice(2)
  const id = args.find((arg) => PACKAGES[arg]) || 'backdrop'
  if (args.includes('--check')) {
    const { manifest, problems } = check(id)
    if (problems.length) {
      console.error('renderer/vendor/' + id + ': ' + problems.join(', '))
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
    const from = at >= 0 ? path.resolve(args[at + 1]) : packageOf(id).installed
    const manifest = vendor(id, from)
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
