const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const app = process.argv[2]
if (!app || !fs.existsSync(app)) {
  console.error('usage: node scripts/check-native-deps.js <path/to/Capy.app>')
  process.exit(2)
}
const OK = [/^\/System\//, /^\/usr\/lib\//, /^@rpath\//, /^@loader_path\//, /^@executable_path\//]
const NATIVE = /\.(bare|node|dylib)$/

const files = []
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) walk(full)
    else if (NATIVE.test(entry.name)) files.push(full)
  }
}
walk(path.join(app, 'Contents'))

let bad = 0
for (const file of files) {
  let out = ''
  try {
    out = execFileSync('otool', ['-L', file], { encoding: 'utf8' })
  } catch {
    continue
  }
  const deps = out
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(' (')[0])
    .filter(Boolean)
  const outside = deps.slice(1).filter((dep) => !OK.some((re) => re.test(dep)))
  if (outside.length) {
    bad++
    console.log(path.relative(app, file) + '\n  ' + outside.join('\n  '))
  }
}
console.log(`${files.length} native files, ${bad} linking outside the app and the system`)
process.exit(bad ? 1 : 0)
