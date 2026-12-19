const fs = require('fs')
const path = require('path')
const { redact } = require('capy-worker/lib/redact')

const MAX = 200 * 1024
const LINE = 600
const BURST = 60
const TAIL = 120

function createLog(dir, { now = Date.now, max = MAX } = {}) {
  const file = dir ? path.join(dir, 'main.log') : null
  const old = dir ? path.join(dir, 'main.old.log') : null
  let size = -1
  let window = { at: 0, count: 0, dropped: 0 }

  function write(text) {
    if (!file) return
    try {
      if (size < 0) {
        fs.mkdirSync(dir, { recursive: true })
        size = fs.existsSync(file) ? fs.statSync(file).size : 0
      }
      const line = new Date(now()).toISOString() + ' ' + clean(text) + '\n'
      if (size + line.length > max / 2) {
        fs.renameSync(file, old)
        size = 0
      }
      fs.appendFileSync(file, line, { mode: 0o600 })
      size += Buffer.byteLength(line)
    } catch {
      size = -1
    }
  }

  function stderr(data) {
    for (const part of String(data).split(/\r?\n/)) {
      if (!part.trim()) continue
      const at = now()
      if (at - window.at >= 60000) {
        if (window.dropped) write(`worker stderr: ${window.dropped} more lines left out`)
        window = { at, count: 0, dropped: 0 }
      }
      if (window.count >= BURST) {
        window.dropped++
        continue
      }
      window.count++
      write('worker stderr: ' + part)
    }
  }

  function tail(lines = TAIL) {
    const read = (name) => {
      try {
        return fs.readFileSync(name, 'utf8')
      } catch {
        return ''
      }
    }
    if (!file) return []
    const all = (read(old) + read(file)).split('\n').filter(Boolean)
    return all.slice(-lines).map(clean)
  }

  return { file, dir, write, stderr, tail }
}

function clean(text) {
  const one = String(text ?? '').replace(/[\r\n\t]+/g, ' ')
  return redact(one).slice(0, LINE)
}

function diagnostics(info, lines) {
  const head = [
    'Capy ' + info.version,
    `${info.platform} ${info.release} (${info.arch})`,
    `Electron ${info.electron} · Chromium ${info.chrome} · Node ${info.node}`,
    info.packaged ? 'packaged' : 'dev'
  ]
  return [...head.map(clean), '', ...lines].join('\n')
}

module.exports = { createLog, diagnostics, clean, MAX, LINE, BURST, TAIL }
