// What the windows may do, after Electron's security checklist
// (https://www.electronjs.org/docs/latest/tutorial/security): Capy's pages are its own files,
// and peers only ever send them data, so a window never navigates, never opens another one
// or a webview, gets only the permissions a call needs, and loads nothing from the network.
// The one HTTP it talks to is this device's blob server on 127.0.0.1, at the port the worker says.
const path = require('path')
const { fileURLToPath } = require('url')
const { app, session } = require('electron')
const { isMac } = require('which-runtime')

const ROOT = path.join(__dirname, '..', 'renderer')
// What a call, its devices and the recovery words' Copy/Paste ask for; nothing else
const PERMISSIONS = new Set([
  'media',
  'display-capture',
  'speaker-selection',
  'fullscreen',
  'clipboard-read',
  'clipboard-sanitized-write'
])
// Schemes a page may load: its own files, what it makes in memory, and DevTools
const LOCAL = new Set(['file:', 'data:', 'blob:', 'devtools:', 'chrome-extension:'])

let blobOrigin = null // 'http://127.0.0.1:<port>' once the worker says it
let devOrigin = null // PEAR_DEV_SERVER_URL's, in dev only
let windows = () => []

function init({ getWindows, devServerUrl = null }) {
  windows = getWindows
  if (devServerUrl && !app.isPackaged) devOrigin = new URL(devServerUrl).origin
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((contents, permission, callback) => {
    callback(PERMISSIONS.has(permission) && isOwn(contents.getURL()))
  })
  ses.setPermissionCheckHandler((contents, permission, origin) => {
    return PERMISSIONS.has(permission) && (isOwn(origin) || isOwn(contents?.getURL()))
  })
  // Every request a page makes; anything else than its own files and the blob server is cut
  ses.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowed(details.url) })
  })
  // Windows and Linux download spellcheck dictionaries from a Google CDN; macOS checks
  // spelling with its own, offline
  if (!isMac) ses.setSpellCheckerEnabled(false)
  app.on('web-contents-created', (event, contents) => {
    contents.on('will-navigate', (evt, url) => {
      if (!isSamePage(contents.getURL(), url)) evt.preventDefault()
    })
    contents.on('will-redirect', (evt, url) => {
      if (!isSamePage(contents.getURL(), url)) evt.preventDefault()
    })
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('will-attach-webview', (evt) => evt.preventDefault())
  })
}

function allowBlobServer(origin) {
  let url
  try {
    url = new URL(origin)
  } catch {
    return
  }
  if (url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port !== '') {
    blobOrigin = url.origin
  }
}

function isAllowed(href) {
  let url
  try {
    url = new URL(href)
  } catch {
    return false
  }
  if (LOCAL.has(url.protocol)) return url.protocol !== 'file:' || isOwn(href)
  return url.origin === blobOrigin || url.origin === devOrigin
}

function isOwn(href) {
  if (typeof href !== 'string' || href === '') return false
  let url
  try {
    url = new URL(href)
  } catch {
    return false
  }
  if (devOrigin && url.origin === devOrigin) return true
  if (url.protocol !== 'file:') return false
  // On Windows `url.pathname` is '/C:/Program Files/…', which never matches 'C:\Program Files\…'
  let file
  try {
    file = path.normalize(fileURLToPath(url))
  } catch {
    return false
  }
  return within(ROOT, file) || isAppFile(file)
}

// The brand and fonts folders sit next to the renderer (the splash's logo)
function isAppFile(file) {
  const root = path.join(__dirname, '..')
  return ['brand', 'assets'].some((dir) => within(path.join(root, dir), file))
}

// Windows paths don't tell 'C:' from 'c:'
function fold(text) {
  return process.platform === 'win32' ? text.toLowerCase() : text
}

function within(folder, file) {
  return fold(file) === fold(folder) || fold(file).startsWith(fold(folder + path.sep))
}

function isSamePage(current, next) {
  try {
    const a = new URL(current)
    const b = new URL(next)
    return a.origin === b.origin && a.pathname === b.pathname && a.search === b.search
  } catch {
    return false
  }
}

// An IPC message from one of Capy's windows showing its own page (Electron's "validate the
// sender of all IPC messages")
function fromApp(evt) {
  const frame = evt.senderFrame
  if (!frame || !isOwn(frame.url)) return false
  return windows().some((win) => !win.isDestroyed() && win.webContents === evt.sender)
}

module.exports = { init, allowBlobServer, isAllowed, isOwn, fromApp }
