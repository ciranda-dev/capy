const path = require('path')
const { fileURLToPath } = require('url')
const { app, session } = require('electron')
const { isMac } = require('which-runtime')

const ROOT = path.join(__dirname, '..', 'renderer')
const PERMISSIONS = new Set([
  'media',
  'display-capture',
  'speaker-selection',
  'fullscreen',
  'clipboard-read',
  'clipboard-sanitized-write'
])
const LOCAL = new Set(['file:', 'data:', 'blob:', 'devtools:', 'chrome-extension:'])

let blobOrigin = null
let devOrigin = null
let extensionDir = null
let windows = () => []

function init({ getWindows, devServerUrl = null, extension = null }) {
  windows = getWindows
  extensionDir = extension && path.dirname(extension)
  if (devServerUrl && !app.isPackaged) devOrigin = new URL(devServerUrl).origin
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((contents, permission, callback) => {
    callback(PERMISSIONS.has(permission) && isOwn(contents.getURL()))
  })
  ses.setPermissionCheckHandler((contents, permission, origin) => {
    return PERMISSIONS.has(permission) && (isOwn(origin) || isOwn(contents?.getURL()))
  })
  ses.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowed(details.url) })
  })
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
  if (LOCAL.has(url.protocol)) {
    return url.protocol !== 'file:' || isOwn(href) || isExtensionFile(url)
  }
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
  const file = fileOf(url)
  return file !== null && (within(ROOT, file) || isAppFile(file))
}

function isExtensionFile(url) {
  const file = fileOf(url)
  return extensionDir !== null && file !== null && within(extensionDir, file)
}

// On Windows `url.pathname` is '/C:/Program Files/…', which never matches 'C:\Program Files\…'
function fileOf(url) {
  if (url.protocol !== 'file:') return null
  try {
    return path.normalize(fileURLToPath(url))
  } catch {
    return null
  }
}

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

function fromApp(evt) {
  const frame = evt.senderFrame
  if (!frame || !isOwn(frame.url)) return false
  return windows().some((win) => !win.isDestroyed() && win.webContents === evt.sender)
}

module.exports = { init, allowBlobServer, isAllowed, isOwn, fromApp }
