process.env.CAPY_E2E_PACKAGED = '1'
const args = process.argv.slice(1).filter((arg) => !arg.startsWith('--'))
process.argv = [process.argv[0], require.resolve('../lib/harness.js'), ...args]
require('../lib/harness.js')
