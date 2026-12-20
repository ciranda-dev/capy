const test = require('brittle')
const fs = require('fs')
const path = require('path')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)

function tmp(t) {
  const os = require('os')
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'capy-extension-')))
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function writePackage(dir, pkg, files = {}) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg))
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), text)
  }
}

const UI = { name: 'capy-enterprise', exports: { '.': './index.js', './ui': './ui/index.js' } }
const UI_FILES = { 'index.js': '', 'ui/index.js': 'export function mount() {}' }

test('should find no extension when the package is not installed', { skip: isBare }, (t) => {
  const { extensionEntry } = require('../electron/extension')
  const app = tmp(t)
  writePackage(app, { name: 'capy' })
  t.is(extensionEntry(app), null)
})

test('should find the ui entry of the package in the app’s node_modules', { skip: isBare }, (t) => {
  const { extensionEntry } = require('../electron/extension')
  const app = tmp(t)
  writePackage(app, { name: 'capy' })
  writePackage(path.join(app, 'node_modules', 'capy-enterprise'), UI, UI_FILES)
  t.is(extensionEntry(app), path.join(app, 'node_modules', 'capy-enterprise', 'ui', 'index.js'))
})

test('should find no extension in a package without a ui export', { skip: isBare }, (t) => {
  const { extensionEntry } = require('../electron/extension')
  const app = tmp(t)
  writePackage(app, { name: 'capy' })
  writePackage(
    path.join(app, 'node_modules', 'capy-enterprise'),
    { name: 'capy-enterprise', exports: { '.': './index.js' } },
    UI_FILES
  )
  t.is(extensionEntry(app), null)
})

test('should not open the whole package to the window', { skip: isBare }, (t) => {
  const { extensionEntry } = require('../electron/extension')
  const app = tmp(t)
  writePackage(app, { name: 'capy' })
  writePackage(
    path.join(app, 'node_modules', 'capy-enterprise'),
    { name: 'capy-enterprise', exports: { './ui': './ui.js' } },
    { 'ui.js': 'export function mount() {}' }
  )
  t.is(extensionEntry(app), null)
})

test('should not take a package from a folder above the app', { skip: isBare }, (t) => {
  const { extensionEntry } = require('../electron/extension')
  const root = tmp(t)
  const app = path.join(root, 'app')
  writePackage(app, { name: 'capy' })
  writePackage(path.join(root, 'node_modules', 'capy-enterprise'), UI, UI_FILES)
  t.is(extensionEntry(app), null)
})

test('should not take a package linked from outside the app', { skip: isBare }, (t) => {
  const { extensionEntry } = require('../electron/extension')
  const root = tmp(t)
  const app = path.join(root, 'app')
  writePackage(app, { name: 'capy' })
  writePackage(path.join(root, 'elsewhere'), UI, UI_FILES)
  fs.mkdirSync(path.join(app, 'node_modules'))
  fs.symlinkSync(
    path.join(root, 'elsewhere'),
    path.join(app, 'node_modules', 'capy-enterprise'),
    'junction'
  )
  t.is(extensionEntry(app), null)
})

async function open(t, extension) {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot({ extension })
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  return app
}

function sentOf(app, type) {
  return app.ipc.sent
    .map(({ data }) => {
      try {
        return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
      } catch {
        return null
      }
    })
    .filter((message) => message?.type === type)
}

test('should leave the slots empty without an extension', { skip: isBare }, async (t) => {
  const app = await open(t, null)
  await app.settle(20)
  t.is(document.getElementById('side-extension').childNodes.length, 0, 'the sidebar slot')
  t.is(document.getElementById('view-extension').childNodes.length, 0, 'the view')
  t.is(app.reported.length, 0, 'no error')
})

test('should mount the extension in its slots and route its view', { skip: isBare }, async (t) => {
  const dir = tmp(t)
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }')
  fs.writeFileSync(
    path.join(dir, 'index.js'),
    `export function mount(host) {
  globalThis.extensionHost = host
  globalThis.extensionCalls = []
  host.slots.sidebar.append(document.createElement('button'))
  host.on('ext-answer', (message) => globalThis.extensionCalls.push(message))
  return {
    show: (opts) => globalThis.extensionCalls.push({ show: opts }),
    hide: () => globalThis.extensionCalls.push({ hide: true })
  }
}
`
  )
  const { pathToFileURL } = require('url')
  const app = await open(t, pathToFileURL(path.join(dir, 'index.js')).href)
  t.teardown(() => {
    delete globalThis.extensionHost
    delete globalThis.extensionCalls
  })
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Lia', look: 1, status: '', words: true },
    enterprise: true
  })
  await app.settle(1300)
  const host = globalThis.extensionHost
  t.ok(host, 'mounted')
  t.is(host.slots.sidebar, document.getElementById('side-extension'), 'the sidebar slot')
  t.ok(document.getElementById('sidebar').contains(host.slots.sidebar), 'inside the sidebar')
  t.is(host.slots.sidebar.childNodes.length, 1, 'what it drew stays')
  t.is(host.slots.view, document.getElementById('view-extension'), 'the view')
  t.is(host.slots.rail, document.getElementById('rail-extension'), 'the collapsed sidebar’s slot')
  t.ok(document.getElementById('sidebar').contains(host.slots.rail), 'inside the sidebar too')
  t.is(host.identity().enterprise, true, 'the last identity')
  t.is(host.lang(), 'en')
  t.is(host.rtl(), false)

  host.open({ id: 'x' })
  t.is(document.getElementById('app').dataset.view, 'extension', 'its view shows')
  t.alike(globalThis.extensionCalls.at(-1), { show: { id: 'x' } })
  host.close()
  t.is(document.getElementById('app').dataset.view, 'main', 'back to the rooms')
  t.alike(globalThis.extensionCalls.at(-1), { hide: true })

  await host.send('ext-ask', { id: 1 })
  t.alike(sentOf(app, 'ext-ask'), [{ type: 'ext-ask', id: 1 }], 'its message reaches the worker')
  app.frame({ type: 'ext-answer', id: 1 })
  await app.settle(5)
  t.alike(globalThis.extensionCalls.at(-1), { type: 'ext-answer', id: 1 }, 'the answer reaches it')
  t.is(app.reported.length, 0, 'no error')
})

function loadGuard(t) {
  const Module = require('module')
  const at = require.resolve('electron')
  const stub = new Module(at)
  stub.exports = { app: { isPackaged: true, on() {} }, session: { defaultSession: {} } }
  stub.loaded = true
  const before = require.cache[at]
  require.cache[at] = stub
  const file = require.resolve('../electron/guard')
  delete require.cache[file]
  const guard = require(file)
  t.teardown(() => {
    delete require.cache[file]
    if (before) require.cache[at] = before
    else delete require.cache[at]
  })
  return guard
}

function initGuard(guard, extension) {
  const ses = {
    setPermissionRequestHandler() {},
    setPermissionCheckHandler() {},
    setSpellCheckerEnabled() {},
    webRequest: { onBeforeRequest() {} }
  }
  require('electron').session.defaultSession = ses
  guard.init({ getWindows: () => [], extension })
}

test(
  'should let the window load the extension’s folder and nothing else',
  { skip: isBare },
  (t) => {
    const { pathToFileURL } = require('url')
    const guard = loadGuard(t)
    const home = path.join(__dirname, '..', 'node_modules', 'capy-enterprise')
    const entry = path.join(home, 'ui', 'index.js')
    const url = (file) => pathToFileURL(file).href
    t.absent(guard.isAllowed(url(entry)), 'nothing before init')
    initGuard(guard, entry)
    t.ok(guard.isAllowed(url(entry)), 'the entry')
    t.ok(guard.isAllowed(url(path.join(home, 'ui', 'console.css'))), 'a file beside it')
    t.absent(guard.isAllowed(url(path.join(home, 'index.js'))), 'the package root')
    t.absent(
      guard.isAllowed(url(path.join(home, 'ui-evil', 'x.js'))),
      'a folder that starts the same'
    )
    t.absent(
      guard.isAllowed(url(path.join(home, 'ui')) + '/../index.js'),
      'a way out of the folder'
    )
    t.absent(guard.isAllowed(url(path.join(home, 'ui')) + '/%2e%2e/index.js'), 'an encoded way out')
    t.absent(guard.isAllowed(url(path.join(home, '..', 'other', 'x.js'))), 'another package')
    t.absent(guard.isOwn(url(entry)), 'never the app’s own page, so it gets no permission or IPC')
    t.ok(guard.isAllowed(url(path.join(__dirname, '..', 'renderer', 'app.js'))), 'the app’s files')
  }
)

test('should allow no package file without an extension', { skip: isBare }, (t) => {
  const { pathToFileURL } = require('url')
  const guard = loadGuard(t)
  initGuard(guard, null)
  const home = path.join(__dirname, '..', 'node_modules', 'capy-enterprise')
  t.absent(guard.isAllowed(pathToFileURL(path.join(home, 'ui', 'index.js')).href))
})

async function extensionOf(t, source) {
  const { pathToFileURL } = require('url')
  const dir = tmp(t)
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }')
  fs.writeFileSync(path.join(dir, 'index.js'), source)
  const app = await open(t, pathToFileURL(path.join(dir, 'index.js')).href)
  await app.settle(1300)
  return app
}

test(
  'should report an extension that fails to mount and keep the app',
  { skip: isBare },
  async (t) => {
    const app = await extensionOf(t, "export function mount() { throw new Error('no mount') }\n")
    t.ok(
      app.reported.some((err) => err.message === 'no mount'),
      'reported'
    )
    t.is(app.uncaught.length, 0, 'nothing uncaught')
    t.is(document.getElementById('side-extension').childNodes.length, 0, 'its slot stays empty')
  }
)

test(
  'should keep the router working when the extension’s view throws',
  { skip: isBare },
  async (t) => {
    const app = await extensionOf(
      t,
      `export function mount(host) {
  globalThis.extensionHost = host
  return {
    show() { throw new Error('no show') },
    hide() { throw new Error('no hide') }
  }
}
`
    )
    t.teardown(() => delete globalThis.extensionHost)
    globalThis.extensionHost.open()
    globalThis.extensionHost.close()
    t.is(document.getElementById('app').dataset.view, 'main', 'back to the rooms')
    const messages = app.reported.map((err) => err.message)
    t.ok(messages.includes('no show') && messages.includes('no hide'), 'both reported')
  }
)
