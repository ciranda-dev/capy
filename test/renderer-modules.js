const test = require('brittle')
const fs = require('fs')
const path = require('path')

// The renderer is plain ES modules with no bundler, so a name one of them imports that its
// module doesn't export, or a module path that isn't there, only fails in the window, when
// that view first loads (a dead screen). Every static import is checked here against what the
// file it names really exports.
const ROOT = path.join(__dirname, '..', 'renderer')

function files(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...files(full))
    else if (entry.name.endsWith('.js')) out.push(full)
  }
  return out
}

function exportsOf(source) {
  const names = new Set()
  for (const m of source.matchAll(
    /^export (?:async )?(?:function\*?|const|let|var|class) (\w+)/gm
  )) {
    names.add(m[1])
  }
  for (const m of source.matchAll(/^export \{([^}]*)\}/gm)) {
    for (const part of m[1].split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
      if (name) names.add(name)
    }
  }
  if (/^export default /m.test(source)) names.add('default')
  return names
}

// Static imports: `import { a, b as c } from './x.js'`, `import d from './x.js'`,
// `import d, { a } from './x.js'`, `import * as m from './x.js'` and `import './x.js'`
function importsOf(source) {
  const out = []
  const re =
    /^import\s+(?:([\w$]+)\s*,?\s*)?(?:\{([\s\S]*?)\}|\*\s+as\s+[\w$]+)?\s*(?:from\s*)?'([^']+)'/gm
  for (const m of source.matchAll(re)) {
    const names = []
    if (m[1]) names.push('default')
    if (m[2]) {
      for (const part of m[2].split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0]
        if (name) names.push(name)
      }
    }
    out.push({ spec: m[3], names })
  }
  return out
}

test('every renderer module imports only what its modules export', (t) => {
  const all = files(ROOT)
  t.ok(all.length > 50, `many modules (${all.length})`)
  let checked = 0
  for (const file of all) {
    const source = fs.readFileSync(file, 'utf8')
    for (const { spec, names } of importsOf(source)) {
      if (!spec.startsWith('.')) continue
      const target = path.resolve(path.dirname(file), spec)
      const where = path.relative(ROOT, file) + ' → ' + spec
      if (!fs.existsSync(target)) {
        t.fail('a module that is not there: ' + where)
        continue
      }
      const exported = exportsOf(fs.readFileSync(target, 'utf8'))
      for (const name of names) {
        checked++
        if (!exported.has(name)) t.fail(`${where} has no export "${name}"`)
      }
    }
  }
  t.ok(checked > 500, `imports checked (${checked})`)
})
