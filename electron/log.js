// The log on disk, for a tester who has nothing else to look at: the window's card ("Show the log", "Copy
// diagnostics") and Settings → Help & feedback open or copy it. <userData>/logs/main.log on every platform:
// - macOS: ~/Library/Application Support/Capy/logs/main.log
// - Windows: %APPDATA%\Capy\logs\main.log
// - Linux: ~/.config/Capy/logs/main.log (a snap's and a flatpak's own config folder)
// It holds the boot's milestones, the worker's stderr and exit codes, and the main process's uncaught errors, every
// line redacted as a bug report is (workers/lib/redact.js), at most LINE characters, the worker's stderr at most
// BURST lines a minute. A ring of main.log and main.old.log of at most MAX / 2 bytes each. Nothing here is sent
// anywhere. Plain fs: the Pear docs don't cover Electron's side.
const fs = require('fs')
const path = require('path')
const { redact } = require('capy-worker/lib/redact')

const MAX = 200 * 1024 // bytes kept, both files together
const LINE = 600 // characters a line keeps
const BURST = 60 // stderr lines a minute
const TAIL = 120 // lines "Copy diagnostics" carries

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
      size = -1 // a full disk, a folder that went: never the app's end, and tried again next time
    }
  }

  // The worker's stderr: one entry per line, at most BURST a minute; what's dropped is counted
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

  // The last lines, both files, redacted once more as they're read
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

// What "Copy diagnostics" puts on the clipboard: the versions and the log's tail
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
