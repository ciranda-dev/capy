// `npm start` runs Electron's own Electron.app, so macOS's Dock and app switcher say
// "Electron". This names that dev copy after package.json#productName before it starts
// (macOS only; packaged builds are named by Forge). It never stops the start
const { execFileSync } = require('child_process')
const path = require('path')
const { productName } = require('../package.json')

const BUDDY = '/usr/libexec/PlistBuddy'
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'

if (process.platform === 'darwin') {
  try {
    const app = path.join(path.dirname(require.resolve('electron')), 'dist', 'Electron.app')
    const plist = path.join(app, 'Contents', 'Info.plist')
    let changed = false
    for (const field of ['CFBundleName', 'CFBundleDisplayName']) {
      if (read(plist, field) === productName) continue
      if (read(plist, field) === null) buddy(plist, `Add :${field} string ${productName}`)
      else buddy(plist, `Set :${field} ${productName}`)
      changed = true
    }
    // Launch Services caches the old name until the bundle is registered again
    if (changed) execFileSync(LSREGISTER, ['-f', app], { stdio: 'ignore' })
  } catch (err) {
    console.warn('dev-name: the dev app keeps its name (' + err.message + ')')
  }
}

function read(plist, field) {
  try {
    return buddy(plist, `Print :${field}`).trim()
  } catch {
    return null
  }
}

function buddy(plist, command) {
  return execFileSync(BUDDY, ['-c', command, plist], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  })
}
