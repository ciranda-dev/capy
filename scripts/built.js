// electron-forge can end with exit 0 and nothing built: under Node 26 it stops while it unpacks Electron
const fs = require('fs')
const path = require('path')
const { productName } = require('../package.json')

const step = process.argv[2]
const out = path.join(__dirname, '..', 'out')
const apps = list(out)
  .filter((name) => name.startsWith(productName + '-' + process.platform + '-'))
  .map((name) => path.join(out, name))
const made = step === 'make' ? list(path.join(out, 'make')) : apps
if (made.length === 0) {
  console.error('electron-forge ' + step + ' built nothing in ' + out)
  process.exit(1)
}
// the release's evidence of the Node that built it
for (const app of apps) fs.writeFileSync(path.join(app, 'build-node.txt'), process.version + '\n')

function list(dir) {
  try {
    return fs.readdirSync(dir)
  } catch {
    return []
  }
}
