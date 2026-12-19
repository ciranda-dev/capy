const test = require('brittle')
const fs = require('fs')
const path = require('path')

// Capy talks to nothing but peers, but for one thing: a typed link's preview, which the sender's
// worker fetches (workers/web.js, through lib/linkpreview.js's guards). The view only loads its own
// files and this device's blob server (electron/guard.js cuts anything else at runtime), and no
// code in electron/, renderer/ or workers/ may call the web. A new call to any of these has to be
// added below, with the reason, or this test fails. The worker's code is the capy-worker package's:
// its workers/ is read where the app installed it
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
// Where one is allowed, and why
const ALLOWED = [
  // the view reads a file or a recording from this device's blob server (127.0.0.1)
  { file: 'renderer/js/views/chat/filesview.js', name: 'fetch(' },
  { file: 'renderer/js/views/chat/clips.js', name: 'fetch(' },
  { file: 'renderer/js/views/chat/voice.js', name: 'fetch(' },
  // a photo to copy: its own blob-server link, to draw it as a PNG
  { file: 'renderer/js/copy.js', name: 'fetch(' },
  // the background effect's own files, read from the app itself (file://, next to the module,
  // renderer/vendor/backdrop): its bundled pictures and its model, never an address
  { file: 'renderer/js/media/backdrop.js', name: 'fetch(' },
  { file: 'renderer/vendor/backdrop/index.js', name: 'fetch(' },
  // the blob server's own origin, http://127.0.0.1:<port>
  { file: 'capy-worker/workers/lib/blobserver.js', name: 'a web URL' },
  // the dev server of the Electron template, never in a packaged app
  { file: 'electron/main.js', name: 'loadURL' },
  // a call's notes as a PDF, a data: URL of the document the window built, in a hidden window whose
  // session cancels every request but data: ones (its fonts)
  { file: 'electron/savepdf.js', name: 'loadURL' },
  // macOS's own Screen Recording settings, for screen sharing
  { file: 'electron/screen.js', name: 'openExternal' },
  // the website's Terms of Use and Privacy Policy, and a message's http/https link the person
  // clicked (electron/links.js checks it), in the person's browser, never in a window
  { file: 'electron/shell.js', name: 'openExternal' },
  // link previews: the sender's worker fetches a typed link's page, with bare-fetch over agents
  // whose lookup refuses non-public addresses, and the guards call the fetch they're given
  { file: 'capy-worker/workers/web.js', name: 'bare-fetch / bare-http' },
  { file: 'capy-worker/workers/lib/linkpreview.js', name: 'fetch(' }
]
// The HTTP clients the app may depend on, for the link previews alone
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

// The code of a line, without what a comment says (a docs link is fine)
function codeOf(line) {
  const trimmed = line.trim()
  if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return ''
  if (trimmed.startsWith('<!--')) return ''
  return line.replace(/(^|\s)\/\/.*$/, '').replace(/\/\*.*?\*\//g, '')
}

// The app's own folders, then the worker package's workers/, as capy-worker/workers/…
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

test('should depend on no HTTP client but the link previews’', (t) => {
  // the app's and its worker package's: the app itself depends on none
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
