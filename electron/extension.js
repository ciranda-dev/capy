const path = require('path')

const APP = path.join(__dirname, '..')
const PACKAGE = 'capy-enterprise'

// only the package installed in the app's own node_modules, never one found further up or on NODE_PATH
function extensionEntry(app = APP) {
  let entry
  try {
    entry = require.resolve(PACKAGE + '/ui', { paths: [app] })
  } catch (err) {
    if (err.code === 'MODULE_NOT_FOUND' || err.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') return null
    throw err
  }
  const home = path.join(app, 'node_modules', PACKAGE)
  // the guard opens the entry's folder to the window, so it must be a folder of its own
  return entry.startsWith(home + path.sep) && path.dirname(entry) !== home ? entry : null
}

module.exports = { extensionEntry }
