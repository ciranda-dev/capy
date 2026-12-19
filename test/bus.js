const test = require('brittle')
const fs = require('fs')
const path = require('path')
const b4a = require('b4a')

// renderer/js/bus.js: one listener that throws, or whose promise rejects, never keeps the next one
// from the worker's message, nor reaches the IPC callback; its error goes to the window's error log
// by reportError, once per kind (safe.js's report). The renderer's modules are ES modules, so they
// are read and evaluated here (as test/language-switch.js does) with a stand-in bridge and window

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'bus.js')
const SOURCE = fs.readFileSync(FILE, 'utf8')
const BODY = SOURCE.replace(/^import [^]*? from .*$/gm, '').replace(/^export /gm, '')
// safe.js, the real one, with the test's window as its globalThis
const SAFE = fs
  .readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'safe.js'), 'utf8')
  .replace(/^export /gm, '')

// TextDecoder for both runtimes (Bare has none built in): what bus.js uses of it
class Decoder {
  decode(data) {
    return b4a.toString(data)
  }
}

function page({ reportError = true, logIpc = false } = {}) {
  const reported = []
  const logged = []
  const lines = []
  let ipc = null
  const bridge = {
    startWorker: () => Promise.resolve(true),
    writeWorkerIPC: () => true,
    onWorkerStdout: () => () => {},
    onWorkerStderr: () => () => {},
    onWorkerIPC: (specifier, fn) => {
      ipc = fn
      return () => {}
    },
    onWorkerExit: () => () => {}
  }
  bridge.logIpc = logIpc
  const window = { bridge }
  if (reportError) window.reportError = (err) => reported.push(err)
  const console = {
    log: (...parts) => lines.push(parts.join(' ')),
    error: (err) => logged.push(err)
  }
  const { report } = new Function('globalThis', 'console', SAFE + '\nreturn { report }')(
    window,
    console
  )
  const bus = new Function(
    'window',
    'console',
    'TextDecoder',
    'report',
    BODY + '\nreturn { start, on, onLegacy, onAny }'
  )(window, console, Decoder, report)
  bus.start()
  return { bus, reported, logged, lines, deliver: (text) => ipc(b4a.from(text)) }
}

test('should give a message to every listener when one of them throws', async (t) => {
  const { bus, reported, deliver } = page()
  const got = []
  bus.on('rooms', () => {
    throw new Error('a view broke')
  })
  bus.on('rooms', () => Promise.reject(new Error('a view broke later')))
  bus.on('rooms', (message) => got.push(message.n))
  bus.onAny(() => {
    throw new Error('any broke')
  })
  t.execution(() => deliver('{"type":"rooms","n":1}'), 'the IPC callback never throws')
  t.alike(got, [1], 'the next listener has it')
  await new Promise((resolve) => setImmediate(resolve))
  t.alike(
    reported.map((err) => err.message),
    ['any broke', 'a view broke', 'a view broke later'],
    'each failure goes to the error log'
  )

  const legacy = []
  bus.onLegacy(() => {
    throw new Error('legacy broke')
  })
  bus.onLegacy((text) => legacy.push(text))
  t.execution(() => deliver('updating'))
  t.alike(legacy, ['updating'], 'the legacy strings too')
})

test('should log a failure where the window has no reportError', (t) => {
  const { bus, logged, deliver } = page({ reportError: false })
  bus.on('x', () => {
    throw new Error('no report')
  })
  deliver('{"type":"x"}')
  t.is(logged[0].message, 'no report')
})

test('should never parse a call’s frames again for the console (1.0.15)', (t) => {
  const { bus, lines, deliver } = page()
  let heard = 0
  bus.on('audio', () => heard++)
  deliver('{"type":"audio","from":"k","seq":1,"data":"AA=="}')
  deliver('{"type":"video","from":"k","seq":1,"data":"AA=="}')
  deliver('{"type":"rooms","rooms":[]}')
  t.is(heard, 1, 'the frame still reaches its listener')
  t.alike(lines, ['worker ipc [ /workers/main.js ]: rooms'], 'only the other message is logged')
  const dev = page({ logIpc: true })
  dev.deliver('{"type":"audio","from":"k","seq":1,"data":"AA=="}')
  t.alike(
    dev.lines,
    ['worker ipc [ /workers/main.js ]: {"type":"audio"}'],
    'the dev switch: its type'
  )
})
