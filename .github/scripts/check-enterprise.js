// the packaged app must carry Capy Enterprise, judging licences by Ciranda's pinned root, on the one corestore
const fs = require('fs')
const path = require('path')

const PINNED = 'ba9c71b182591ce22f088a6504962f7a9bca9dfa649424133a0c9d3665922322'

const modules = path.resolve(process.argv[2], 'node_modules')
const home = path.join(modules, 'capy-enterprise')
const fail = (message) => {
  console.error('::error::' + message)
  process.exit(1)
}
if (!fs.existsSync(path.join(home, 'ui', 'index.js'))) fail('no capy-enterprise/ui in ' + home)
const root = /const ROOT = b4a\.from\('([0-9a-f]{64})', 'hex'\)/.exec(
  fs.readFileSync(path.join(home, 'lib', 'orglicense.js'), 'utf8')
)
if (root?.[1] !== PINNED) fail('capy-enterprise judges licences by ' + (root?.[1] || 'no root'))
// capy-worker patches the corestore it loads, so Enterprise rooms must share that one copy
const copies = []
const visit = (dir) => {
  for (const name of readdir(dir)) {
    const at = path.join(dir, name)
    if (name === 'corestore') copies.push(at)
    const scoped = name.startsWith('@') ? readdir(at).map((one) => path.join(at, one)) : [at]
    for (const pkg of scoped) visit(path.join(pkg, 'node_modules'))
  }
}
visit(modules)
if (copies.length !== 1) fail('corestore ' + copies.length + ' times: ' + copies.join(', '))
console.log(
  'capy-enterprise ' +
    require(path.join(home, 'package.json')).version +
    ' with the pinned root, and one corestore'
)

function readdir(dir) {
  try {
    return fs.readdirSync(dir)
  } catch {
    return []
  }
}
