// node-gyp-build finds a prebuild by prebuilds/<platform>-<arch>: each package that loads one must find it in the packaged app
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const [app, platform, arch] = process.argv.slice(2)
if (!app || !platform || !arch) {
  console.error('usage: node scripts/check-prebuilds.js <app dir> <platform> <arch>')
  process.exit(2)
}

const modules = path.join(app, 'node_modules')
const gyp = path.join(modules, 'node-gyp-build')
let bad = 0
for (const name of fs.readdirSync(modules)) {
  const dir = path.join(modules, name)
  const pkg = readJSON(path.join(dir, 'package.json'))
  if (!pkg?.dependencies?.['node-gyp-build'] || !fs.existsSync(path.join(dir, 'prebuilds'))) {
    continue
  }
  const prebuilds = path.join(dir, 'prebuilds') + path.sep
  try {
    const found = execFileSync(
      process.execPath,
      ['-e', 'console.log(require(process.argv[1]).path(process.argv[2]))', gyp, dir],
      {
        env: { ...process.env, npm_config_platform: platform, npm_config_arch: arch },
        encoding: 'utf8'
      }
    ).trim()
    // a build/Release binary would be loaded first, whatever arch it was built for
    if (!found.startsWith(prebuilds)) throw new Error('it loads ' + found)
    console.log(name + ': its prebuild for ' + platform + '-' + arch + ' is found')
  } catch (err) {
    bad++
    console.error(
      name + ': no prebuild for ' + platform + '-' + arch + ': ' + (err.stderr || err.message)
    )
  }
  for (const left of rebuilt(dir)) {
    bad++
    console.error(name + ': bin/' + left + ' is a local @electron/rebuild binary, not a prebuild')
  }
}
if (bad) process.exit(1)

// @electron/rebuild keeps what it built in bin/<platform>-<arch>-<abi>
function rebuilt(dir) {
  try {
    return fs.readdirSync(path.join(dir, 'bin')).filter((entry) => /^\w+-\w+-\d+$/.test(entry))
  } catch {
    return []
  }
}

function readJSON(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}
