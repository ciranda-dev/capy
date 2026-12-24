// an electron/ module loaded with a stand-in electron, and forgotten after the test with what it loaded
module.exports = function stubbed(t, name, app = {}) {
  const Module = require('module')
  const electron = {
    app: { getPath: () => '', getName: () => 'Capy', isPackaged: true, ...app },
    dialog: {},
    ipcMain: { on() {}, handle() {} }
  }
  const at = require.resolve('electron')
  const stub = new Module(at)
  stub.exports = electron
  stub.loaded = true
  const before = require.cache[at]
  const cached = new Set(Object.keys(require.cache))
  require.cache[at] = stub
  const file = require.resolve('../../electron/' + name)
  delete require.cache[file]
  const loaded = require(file)
  t.teardown(() => {
    for (const key of Object.keys(require.cache)) if (!cached.has(key)) delete require.cache[key]
    delete require.cache[file]
    if (before) require.cache[at] = before
    else delete require.cache[at]
  })
  return loaded
}
