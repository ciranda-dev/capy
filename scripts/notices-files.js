// What the notices read from disk: the shipped npm packages, their license files and copyright lines
const fs = require('fs')
const path = require('path')

function installed(modules) {
  const found = new Map()
  const visit = (dir) => {
    for (const name of readdir(dir)) {
      if (name.startsWith('.')) continue
      if (name.startsWith('@')) {
        for (const scoped of readdir(path.join(dir, name))) take(path.join(dir, name, scoped))
      } else take(path.join(dir, name))
    }
  }
  const take = (dir) => {
    const pkg = readJSON(path.join(dir, 'package.json'))
    if (!pkg?.name) return
    const key = pkg.name + '@' + pkg.version
    if (!found.has(key)) found.set(key, { dir, pkg })
    visit(path.join(dir, 'node_modules'))
  }
  visit(modules)
  return [...found.values()]
}

// as forge prunes it; optional ones not installed here (another platform's) are left out
function production(root) {
  const found = new Map()
  const queue = [{ dir: root, pkg: readJSON(path.join(root, 'package.json')) }]
  const seen = new Set()
  while (queue.length) {
    const { dir, pkg } = queue.shift()
    const wants = { ...(pkg.optionalDependencies || {}), ...(pkg.dependencies || {}) }
    for (const name of Object.keys(wants)) {
      const at = resolve(dir, name, root)
      if (!at || seen.has(at)) continue
      seen.add(at)
      const dep = readJSON(path.join(at, 'package.json'))
      if (!dep) continue
      const key = dep.name + '@' + dep.version
      if (!found.has(key)) found.set(key, { dir: at, pkg: dep })
      queue.push({ dir: at, pkg: dep })
    }
  }
  return [...found.values()]
}

function resolve(from, name, root) {
  let dir = from
  for (;;) {
    const at = path.join(dir, 'node_modules', name)
    if (fs.existsSync(path.join(at, 'package.json'))) return at
    if (path.resolve(dir) === path.resolve(root)) return null
    const up = path.dirname(dir)
    if (path.basename(up) === 'node_modules') {
      dir = path.dirname(up)
    } else if (path.basename(path.dirname(up)) === 'node_modules') {
      dir = path.dirname(path.dirname(up))
    } else {
      dir = up
    }
  }
}

function isNative(dir, pkg) {
  if (pkg.addon === true || fs.existsSync(path.join(dir, 'prebuilds'))) return true
  const stack = [dir]
  while (stack.length) {
    const at = stack.pop()
    for (const entry of readdirEntries(at)) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const file = path.join(at, entry.name)
      if (entry.isDirectory()) stack.push(file)
      else if (entry.isFile() && /\.(bare|node|dylib|so|dll|exe|wasm)$|^[^.]+$/.test(entry.name)) {
        if (isBinary(file)) return true
      }
    }
  }
  return false
}

function compiledFiles(dir) {
  const found = []
  const stack = [dir]
  while (stack.length) {
    const at = stack.pop()
    for (const entry of readdirEntries(at)) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const file = path.join(at, entry.name)
      const compiled = /\.wasm\.js$/.test(entry.name) || isBinary(file)
      if (entry.isDirectory()) stack.push(file)
      else if (entry.isFile() && compiled) found.push(file)
    }
  }
  return found.sort()
}

function isBinary(file) {
  let fd = null
  try {
    fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(4)
    if (fs.readSync(fd, head, 0, 4, 0) < 4) return false
    const word = head.readUInt32BE(0)
    return (
      [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0x7f454c46].includes(word) ||
      head.subarray(0, 2).toString('latin1') === 'MZ' ||
      word === 0x0061736d // WebAssembly ('\0asm'): compiled code too
    )
  } catch {
    return false
  } finally {
    if (fd !== null) fs.closeSync(fd)
  }
}

function licenseFiles(dir) {
  return readdirEntries(dir)
    .filter(
      (entry) =>
        entry.isFile() && /^(licen[cs]e|copying|notice|unlicense)([-._].*)?$/i.test(entry.name)
    )
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((entry) => ({ name: entry.name, text: readText(path.join(dir, entry.name)) }))
    .filter((file) => file.text.trim())
}

function fileName(name) {
  return name.replace(/[^A-Za-z0-9._-]+/g, '_')
}

// not a license's own words about copyright, nor the copyright of the license text itself
function copyrightLines(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim().replace(/^[#*/;\s-]+/, ''))
    .filter((line) => line.length < 200 && isCopyright(line))
}

const NOT_A_HOLDER = /^(and|notice|holders?|owner|license|law|statement|protection|treaty|the)\b/i

function isCopyright(line) {
  if (/Free Software Foundation|\[yyyy\]|\[name of copyright owner\]|<year>/i.test(line)) {
    return false
  }
  if (/^(\(c\)|©)\s*\d{4}/i.test(line)) return true
  const match = /^copyright\b\s*(.*)$/i.exec(line)
  if (!match) return false
  const rest = match[1]
  if (/^(\(c\)|©|\d{4})/i.test(rest)) return true
  return /^[A-Z]/.test(rest) && !NOT_A_HOLDER.test(rest)
}

function authorOf(pkg) {
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
  return String(author || '')
    .replace(/\s*[<(].*$/, '')
    .trim()
}

// npm's shorthands through fixed.json's hosts, and git's own forms as the https page they are
function repositoryOf(pkg, hosts = {}) {
  let url = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || ''
  if (!url && typeof pkg.homepage === 'string') url = pkg.homepage
  const short = /^(github|gitlab|bitbucket):(.+)$/.exec(url) || /^()([\w-]+\/[\w.-]+)$/.exec(url)
  if (short) url = (hosts[short[1] || 'github'] || '') + short[2]
  return url
    .replace(/^git\+/, '')
    .replace(/^git:(?=\/\/)/, 'https:')
    .replace(/^ssh:\/\/git@/, 'https://')
    .replace(/^git@([^:]+):/, (all, host) => 'https://' + host + '/')
    .replace(/\.git$/, '')
    .replace(/#.*$/, '')
}

function addonOf(addons, name) {
  if (addons[name]) return addons[name]
  for (const [key, entry] of Object.entries(addons)) {
    if (key.endsWith('*') && name.startsWith(key.slice(0, -1))) return entry
  }
  return null
}

function unique(list) {
  return [...new Set(list)]
}

function readJSON(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

function readdir(dir) {
  try {
    return fs.readdirSync(dir)
  } catch {
    return []
  }
}

function readdirEntries(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

module.exports = {
  installed,
  production,
  isNative,
  compiledFiles,
  isBinary,
  licenseFiles,
  fileName,
  copyrightLines,
  authorOf,
  repositoryOf,
  addonOf,
  unique,
  readJSON,
  readText,
  readdirEntries
}
