const test = require('brittle')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const WORKER = path.dirname(require.resolve('capy-worker/package.json'))
const DIRS = ['workers', 'renderer', 'electron', 'scripts']
const CODE = /\.(js|cjs|mjs|html|css)$/

const CLIENTS = [
  'bare-fetch',
  'bare-http1',
  'bare-https',
  'bare-ws',
  'http',
  'https',
  'node:http',
  'node:https',
  'http2',
  'node:http2',
  'undici',
  'node-fetch',
  'cross-fetch',
  'axios',
  'got',
  'superagent',
  'ws'
]

const WEB = 'capy-worker/workers/web.js'
const WEB_CLIENTS = ['bare-fetch', 'bare-http1', 'bare-https']

const FETCHES = [
  'renderer/js/copy.js: fetch(src)',
  'renderer/js/media/backdrop.js: fetch(pictureUrl(id))',
  'renderer/js/views/chat/clips.js: fetch(player.links[0])',
  'renderer/js/views/chat/clips.js: fetch(link)',
  'renderer/js/views/chat/filesview.js: fetch(link)',
  'renderer/js/views/chat/voice-texts.js: fetch(link)',
  'renderer/js/views/chat/voice.js: fetch(link)',
  'renderer/vendor/backdrop/index.js: fetch(model)',
  'renderer/vendor/deepfilternet/dist/deepfilternet.js: fetch(e)'
]

// never opened: the SVG namespace, the invite link and DeepFilterNet's worklet location; loopback is the blob server
const LOOPBACK = /^http:\/\/127\.0\.0\.1(:[0-9*]+)?(\/|;|$)/
const NAMES = [
  'http://www.w3.org/2000/svg',
  'https://capy.ciranda.dev/join',
  'https://audio-worklet.local/audio-worklet-processor.js'
]

function sources() {
  const files = []
  const places = [
    ...DIRS.map((dir) => ({ root: ROOT, dir, prefix: '' })),
    { root: WORKER, dir: 'workers', prefix: 'capy-worker/' }
  ]
  for (const { root, dir, prefix } of places) {
    for (const name of fs.readdirSync(path.join(root, dir), { recursive: true })) {
      const own = dir + '/' + String(name).split(path.sep).join('/')
      const rel = prefix + own
      if (!CODE.test(rel) || rel.startsWith('renderer/fonts/')) continue
      if (!fs.statSync(path.join(root, own)).isFile()) continue
      files.push({ rel, text: fs.readFileSync(path.join(root, own), 'utf8') })
    }
  }
  return files.sort((a, b) => (a.rel < b.rel ? -1 : 1))
}

function inComment(line, at) {
  const trimmed = line.trim()
  if (/^(\/\/|\/\*|\*|<!--)/.test(trimmed)) return true
  return /(^|\s)\/\//.test(line.slice(0, at))
}

function hits(files, pattern) {
  const found = []
  for (const { rel, text } of files) {
    text.split('\n').forEach((line, index) => {
      for (const match of line.matchAll(pattern)) {
        if (!inComment(line, match.index)) found.push({ rel, line: index + 1, match })
      }
    })
  }
  return found
}

test('the app has its code to read', (t) => {
  const files = sources()
  t.ok(
    files.some((file) => file.rel === 'capy-worker/workers/main.js'),
    'the worker'
  )
  t.ok(
    files.some((file) => file.rel === 'renderer/index.html'),
    'the window'
  )
  t.ok(
    files.some((file) => file.rel === 'electron/main.js'),
    'the main process'
  )
})

test('no HTTP or WebSocket client is required or imported', (t) => {
  const files = sources()
  const names = CLIENTS.map((name) => name.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')).join('|')
  const pattern = new RegExp(
    `(require\\(\\s*|import\\(\\s*|from\\s+)['"](${names})(/[^'"]*)?['"]`,
    'g'
  )
  const all = hits(files, pattern)
  const found = all
    .filter(({ rel, match }) => !(rel === WEB && WEB_CLIENTS.includes(match[2]) && !match[3]))
    .map(({ rel, line, match }) => `${rel}:${line} ${match[0]}`)
  t.alike(found, [], 'none but the link previews’: ' + (found.join(', ') || 'nothing found'))
  t.alike(
    all.filter(({ rel }) => rel === WEB).map(({ match }) => match[2]),
    WEB_CLIENTS,
    'the link previews’ network is bare-fetch over bare-http1 and bare-https'
  )
})

test('the link previews’ network resolves names only through the guard', (t) => {
  const web = fs.readFileSync(path.join(WORKER, 'workers/web.js'), 'utf8')
  t.ok(web.includes('const lookup = guardedLookup(dns.lookup)'), 'the guarded lookup')
  t.ok(web.includes("'http:': new http.Agent({ lookup"), 'for HTTP')
  t.ok(web.includes("'https:': new https.Agent({ lookup"), 'and HTTPS')
  const worker = fs.readFileSync(path.join(WORKER, 'workers/main.js'), 'utf8')
  t.ok(worker.includes("linkPreview: require('./web')"), 'handed to the session by the worker')
})

test('no other way to ask the web', (t) => {
  const files = sources()
  const pattern =
    /\b(XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|fallbackSrc)\b|\bnet\.(request|fetch)\s*\(|\.loadURL\(\s*['"`]https?:/g
  const found = hits(files, pattern).map(({ rel, line, match }) => `${rel}:${line} ${match[0]}`)
  t.alike(
    found,
    [],
    'no XMLHttpRequest, WebSocket, EventSource, beacon, Electron net or QVAC fallbackSrc'
  )
})

test('every fetch() reads the blob server, and only the window fetches', (t) => {
  const files = sources()
  const found = hits(files, /\bfetch\(([^)]*\)?)\)/g).map(
    ({ rel, match }) => `${rel}: fetch(${match[1]})`
  )
  t.alike(
    found,
    FETCHES,
    'the reads of blob-server links and of the app’s own files, and nothing else'
  )
  t.ok(
    found.every((call) => call.startsWith('renderer/')),
    'nothing in workers/ or electron/ calls fetch() on one line'
  )
  const worker = hits(
    files.filter(
      ({ rel }) => /^(capy-worker\/)?workers\//.test(rel) || rel.startsWith('electron/')
    ),
    /\bfetch\(/g
  ).map(({ rel }) => rel)
  t.alike(
    worker,
    ['capy-worker/workers/lib/linkpreview.js'],
    'and the worker’s only one is the link previews’'
  )
})

test('no web address in the code', (t) => {
  const files = sources()
  const found = hits(files, /\b(https?|wss?):\/\/[^\s'"`)<>]+/g)
    .filter(({ match }) => !NAMES.includes(match[0]) && !LOOPBACK.test(match[0]))
    .map(({ rel, line, match }) => `${rel}:${line} ${match[0]}`)
  t.alike(found, [], 'addresses only in comments (docs links), never in code')
})

test('package.json depends on no HTTP client but the link previews’', (t) => {
  const deps = [ROOT, WORKER].flatMap((dir) =>
    Object.keys(
      JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).dependencies || {}
    )
  )
  t.alike(
    deps.filter((name) => CLIENTS.includes(name)),
    WEB_CLIENTS,
    'none of ' + deps.length + ' dependencies but the link previews’'
  )
})

test('the comment check sees comments and code apart', (t) => {
  t.ok(inComment('// see https://docs.pears.com/', 7))
  t.ok(inComment('  * https://docs.pears.com/', 4))
  t.ok(inComment('foo() // https://example.com', 9))
  t.absent(inComment("fetch('https://example.com')", 7))
  t.absent(inComment("const a = 'x://y' + 'https://example.com'", 23))
})
