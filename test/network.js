const test = require('brittle')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const WORKER = path.dirname(require.resolve('capy-worker/package.json'))
const DIRS = ['electron', 'renderer', 'workers']
const EXTENSIONS = new Set(['.js', '.cjs', '.mjs', '.html', '.css'])
const FORBIDDEN = [
  { name: 'fetch(', re: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /XMLHttpRequest/ },
  { name: 'WebSocket', re: /\bWebSocket\s*\(/ },
  { name: 'EventSource', re: /\bEventSource\s*\(/ },
  { name: 'sendBeacon', re: /sendBeacon/ },
  { name: 'http(s).request/get', re: /\bhttps?\.(request|get)\s*\(/ },
  { name: "require('http(s)')", re: /require\(\s*['"](node:)?https?['"]\s*\)/ },
  { name: 'bare-fetch / bare-http', re: /bare-(fetch|http1|https)/ },
  { name: 'other HTTP clients', re: /(require\(\s*|from\s+)['"](undici|node-fetch|axios|got)['"]/ },
  {
    name: 'net / tcp sockets',
    re: /\bnet\.(connect|createConnection)\s*\(|bare-tcp|require\(\s*['"](node:)?net['"]/
  },
  { name: "Electron's net", re: /\bnet\.(request|fetch)\s*\(/ },
  { name: 'loadURL', re: /\.loadURL\s*\(/ },
  { name: 'openExternal', re: /\bopenExternal\s*\(/ },
  { name: 'QVAC over HTTP', re: /fallbackSrc|modelSrc:\s*['"]https?:/ },
  { name: 'a web URL', re: /https?:\/\/(?!(www\.w3\.org\/2000\/svg|127\.0\.0\.1[:'"*]))/ }
]
const ALLOWED = [
  { file: 'renderer/js/views/chat/filesview.js', name: 'fetch(' },
  { file: 'renderer/js/views/chat/clips.js', name: 'fetch(' },
  { file: 'renderer/js/views/chat/voice.js', name: 'fetch(' },
  { file: 'renderer/js/views/chat/voice-texts.js', name: 'fetch(' },
  { file: 'renderer/js/copy.js', name: 'fetch(' },
  { file: 'renderer/js/media/backdrop.js', name: 'fetch(' },
  { file: 'renderer/vendor/backdrop/index.js', name: 'fetch(' },
  // its own wasm and model, next to it; the URL is the location its worklet gives itself, never opened
  { file: 'renderer/vendor/deepfilternet/dist/deepfilternet.js', name: 'fetch(' },
  {
    file: 'renderer/vendor/deepfilternet/dist/assets/deepfilternet-worklet-processor.js',
    name: 'a web URL'
  },
  { file: 'renderer/js/invite.js', name: 'a web URL' },
  { file: 'capy-worker/workers/lib/blobserver.js', name: 'a web URL' },
  { file: 'electron/main.js', name: 'loadURL' },
  { file: 'electron/savepdf.js', name: 'loadURL' },
  { file: 'electron/screen.js', name: 'openExternal' },
  { file: 'electron/callkeys.js', name: 'openExternal' },
  { file: 'electron/shell.js', name: 'openExternal' },
  { file: 'capy-worker/workers/web.js', name: 'bare-fetch / bare-http' },
  { file: 'capy-worker/workers/lib/linkpreview.js', name: 'fetch(' },
  // AI tools: a socket in the storage folder (a named pipe on Windows), never the network
  { file: 'capy-worker/workers/lib/mcp-bridge.js', name: 'net / tcp sockets' },
  { file: 'capy-worker/workers/lib/mcp-relay.js', name: 'net / tcp sockets' },
  { file: 'electron/mcp.js', name: 'net / tcp sockets' }
]
const LINK_PREVIEW_CLIENTS = ['bare-fetch', 'bare-http1', 'bare-https']

function filesIn(dir) {
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...filesIn(full))
    else if (EXTENSIONS.has(path.extname(entry.name))) files.push(full)
  }
  return files
}

function codeOf(line) {
  const trimmed = line.trim()
  if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return ''
  if (trimmed.startsWith('<!--')) return ''
  return line.replace(/(^|\s)\/\/.*$/, '').replace(/\/\*.*?\*\//g, '')
}

function sources() {
  const files = []
  for (const dir of DIRS) {
    for (const file of filesIn(path.join(ROOT, dir))) {
      files.push({ file, rel: path.relative(ROOT, file).split(path.sep).join('/') })
    }
  }
  for (const file of filesIn(path.join(WORKER, 'workers'))) {
    files.push({
      file,
      rel: 'capy-worker/' + path.relative(WORKER, file).split(path.sep).join('/')
    })
  }
  return files
}

test('should make no web request from the app, the view or the workers', (t) => {
  const found = []
  for (const { file, rel } of sources()) {
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      const code = codeOf(line)
      for (const { name, re } of FORBIDDEN) {
        if (!re.test(code)) continue
        if (ALLOWED.some((allowed) => allowed.file === rel && allowed.name === name)) continue
        found.push(`${rel}:${i + 1} ${name}: ${line.trim().slice(0, 100)}`)
      }
    })
  }
  t.alike(found, [], found.length ? found.join('\n') : 'none')
})

// the allow entries above for capy-worker's AI tools: a local socket path or pipe name, never a host or port
test('should open the AI tools socket only by a path, never by a host or port', (t) => {
  const read = (name) =>
    fs
      .readFileSync(path.join(WORKER, 'workers', 'lib', name), 'utf8')
      .split('\n')
      .map(codeOf)
      .join('\n')
  const bridge = read('mcp-bridge.js')
  const relay = read('mcp-relay.js')
  const calls = (code) =>
    [...code.matchAll(/\b(?:net\.\w+|\w+\.(?:listen|connect))\([^)]*\)?/g)].map((m) => m[0])
  t.alike(calls(bridge), [
    'net.createServer({ allowHalfOpen: true }, (socket)',
    'server.listen(address, resolve)'
  ])
  t.alike(calls(relay), ['net.connect(address.path)'])
  const own = fs
    .readFileSync(path.join(ROOT, 'electron', 'mcp.js'), 'utf8')
    .split('\n')
    .map(codeOf)
    .join('\n')
  t.alike(
    calls(own),
    ['net.Socket({ fd: 0, readable: true, writable: false })'],
    'Capy --mcp opens only its own stdin'
  )
  t.ok(
    /const address =\s*this\.pipes === null\s*\?\s*path\.join\(this\.dir, 'mcp\.sock'\)\s*:\s*path\.join\(this\.pipes, /.test(
      bridge
    ),
    'the bridge listens on a file in the storage folder, or a pipe in the pipes folder'
  )
  t.ok(
    /JSON\.stringify\(\{ path: address, token \}\)/.test(bridge),
    'and writes that path for the relay'
  )
  t.absent(/\b(port|host|hostname)\b/i.test(bridge + relay), 'no host or port anywhere')
})

test('should depend on no HTTP client but the link previews’', (t) => {
  const deps = [ROOT, WORKER].flatMap((dir) => {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    return Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })
  })
  const clients = /^(bare-fetch|bare-http1|bare-https|node-fetch|axios|undici|got|request)$/
  t.alike(
    deps.filter((dep) => clients.test(dep)),
    LINK_PREVIEW_CLIENTS
  )
})

test('should catch a request a change would add', (t) => {
  const lines = [
    "const res = await fetch('https://tenor.googleapis.com/v2/search')",
    "const http = require('http')",
    "img.src = 'https://example.com/pixel.gif'",
    "require('bare-fetch')",
    "const axios = require('axios')"
  ]
  for (const line of lines) {
    t.ok(
      FORBIDDEN.some(({ re }) => re.test(codeOf(line))),
      line
    )
  }
  t.absent(FORBIDDEN.some(({ re }) => re.test(codeOf('// see https://docs.pears.com/'))))
  t.absent(FORBIDDEN.some(({ re }) => re.test(codeOf("const NS = 'http://www.w3.org/2000/svg'"))))
})
