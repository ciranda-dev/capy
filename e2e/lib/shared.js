// The roles of a run meet through files in the shared dir: one role signals, the other waits
const fs = require('fs')
const path = require('path')

function createShared(dir, out) {
  // Writes <shared>/<name> (with `content`, a string or JSON), atomically
  function signal(name, content = '') {
    const file = path.join(dir, name)
    const text = typeof content === 'string' ? content : JSON.stringify(content)
    fs.writeFileSync(file + '.tmp', text)
    fs.renameSync(file + '.tmp', file)
    out.file('signal ' + name)
  }

  // Resolves with <shared>/<name>'s text once it exists
  async function untilFile(name, ms = 120000) {
    const file = path.join(dir, name)
    const started = Date.now()
    while (Date.now() - started < ms) {
      try {
        return fs.readFileSync(file, 'utf8')
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    throw out.timeout(`the "${name}" signal`, ms)
  }

  function hasFile(name) {
    return fs.existsSync(path.join(dir, name))
  }

  return { signal, untilFile, hasFile }
}

module.exports = { createShared }
