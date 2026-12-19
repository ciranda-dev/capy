// The e2e on the installed snap (CAPY_E2E_SNAP_BIN, see e2e/README.md): Electron's entry for a
// copy of the snap's own binary that e2e/snap/prepare.sh set up, started inside the snap's strict
// confinement by `snap run --shell capy` (e2e/lib/run.js). A packaged Electron always loads the
// resources/app next to its binary, so that resources/app holds only the snap's own package.json
// with this file as its `main`; the harness then requires the snap's own electron/main.js
// (CAPY_E2E_APP, /snap/capy/current/resources/app), with the flags a person's launch gives it.
// Chromium's switches (--no-sandbox, as the snap's command passes it) stay on the command line;
// the harness gets its three arguments as `electron e2e/lib/harness.js <role> <storage> <shared>`
// would give them
process.env.CAPY_E2E_PACKAGED = '1'
const args = process.argv.slice(1).filter((arg) => !arg.startsWith('--'))
process.argv = [process.argv[0], require.resolve('../lib/harness.js'), ...args]
require('../lib/harness.js')
