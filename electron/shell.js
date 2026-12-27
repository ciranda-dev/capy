const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  nativeImage,
  ipcMain,
  nativeTheme,
  screen,
  systemPreferences,
  clipboard,
  ClipboardItem,
  dialog,
  shell,
  safeStorage,
  session
} = require('electron')
const fs = require('fs')
const path = require('path')
const { openExternalLink } = require('./links')
const { create: createPdfSaver } = require('./savepdf')
const LANGUAGES = require('./languages')
const report = require('./report')
const { createPinLock, keychainSeal } = require('./pin')
const lockstate = require('./lockstate')
const { createWordsClip } = require('./wordsclip')
const { menuTemplate } = require('./menu')
const notifications = require('./notifications')
const dialogs = require('./dialogs')
const { create: createCommands } = require('./commands')

const ROOT = path.join(__dirname, '..')
const POPOVER_WIDTH = 336
const isMac = process.platform === 'darwin'
const isWindows = process.platform === 'win32'

let mainWindow = () => null
let showMainWindow = () => {}
let commands = null
let tray = null
let popover = null
let state = {
  me: null,
  peers: 0,
  connected: false,
  unread: [],
  currentRoomId: null,
  currentInvite: null,
  dnd: false,
  badge: true,
  keep: true
}
let words = {}
let language = 'en'
let trayMenuKey = ''
let remembered = null
let appMenu = null
let secure = false
let shielded = false
const wordsClip = createWordsClip({ clipboard, ClipboardItem })
const lock = lockstate.createLock()
let shownLocked = false
let pins = null
const PIN_FILE = 'pin-lock.json'

const SITE = siteOf(require('../package.json').capy?.site)
const LEGAL = ['terms', 'privacy']
// the languages the site is in
const SITE_LANGUAGES = ['pt-BR', 'es', 'ar', 'zh-CN']

const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other']
function t(text, vars) {
  let out = words[text] ?? text
  if (Array.isArray(out)) {
    const count = Number(vars?.count)
    const form = new Intl.PluralRules(language).select(Number.isFinite(count) ? count : 0)
    out = out[FORMS.indexOf(form)] ?? out[out.length - 1]
  }
  return vars ? out.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? vars[name] : all)) : out
}

function init({ getWindow, showWindow, log = null, diagnostics = null }) {
  mainWindow = getWindow
  showMainWindow = showWindow
  commands = createCommands({
    getWindow,
    openWindow: () => showMainWindow({ inactive: true }),
    isLocked
  })

  ipcMain.on('app:commands-ready', (evt) => {
    if (fromMain(evt)) commands.onReady(evt.sender)
  })

  ipcMain.handle('app:show-log', (evt) => fromMain(evt) && dialogs.showLog(log))
  ipcMain.handle('app:diagnostics', (evt) => (fromMain(evt) && diagnostics ? diagnostics() : ''))

  ipcMain.on('app:state', (evt, next) => {
    if (!fromMain(evt)) return
    state = clean(next)
    update()
  })
  ipcMain.on('app:look', (evt, look) => {
    if (fromMain(evt)) setLook(look)
  })
  ipcMain.on('app:open-legal', (evt, doc) => {
    if (fromMain(evt)) openLegal(doc)
  })
  ipcMain.handle('app:open-link', (evt, link) => {
    if (!fromMain(evt) || secure || isLocked()) return false
    return openExternalLink(link, (href) => shell.openExternal(href))
  })
  ipcMain.on('app:notify', (evt, options) => {
    if (fromMain(evt)) notify(options)
  })
  ipcMain.on('app:clearNotifications', (evt, roomId) => {
    if (!fromMain(evt) || typeof roomId !== 'string') return
    notifications.clearRoom(roomId)
  })
  ipcMain.handle('app:canPromptTouchID', () => canPromptTouchID())
  ipcMain.handle('app:promptTouchID', async (evt, reason) => {
    if (!fromMain(evt)) return { ok: false, cancelled: true }
    const answer = await promptTouchID(reason)
    if (answer.ok) unlock()
    return answer
  })
  ipcMain.handle('app:lock', (evt, on = true) => {
    if (!fromMain(evt) || on === false) return false
    return lockWindow()
  })
  ipcMain.handle('app:pin-status', async (evt) => {
    if (!fromMain(evt)) return null
    const status = await pinCall((pin) => pin.status())
    return status?.failed
      ? { set: true, broken: true, failed: true, waitMs: 0, left: 0, keychain: false }
      : status
  })
  ipcMain.handle('app:pin-open-damaged', async (evt) => {
    if (!fromMain(evt)) return false
    if ((await pinCall((pin) => pin.damaged())) !== true) return false
    console.error('Capy opened without its PIN: the PIN record could not be read')
    unlock()
    return true
  })
  ipcMain.handle('app:pin-set', (evt, value) =>
    fromMain(evt) ? pinCall((pin) => pin.set(value)) : refused
  )
  ipcMain.handle('app:pin-verify', (evt, value) =>
    fromMain(evt) ? pinCall((pin) => pin.verify(value), true) : refused
  )
  ipcMain.handle('app:pin-change', (evt, current, next) =>
    fromMain(evt) ? pinCall((pin) => pin.change(current, next), true) : refused
  )
  ipcMain.handle('app:pin-remove', (evt, current) =>
    fromMain(evt) ? pinCall((pin) => pin.remove(current), true) : refused
  )
  const lockOnLoad = () =>
    pinCall((pin) => pin.status()).then((status) => {
      if (status?.set) lockWindow()
    })
  const watchLock = (win) => {
    win.webContents.on('did-start-loading', () => {
      if (isMainWindow(win)) lockOnLoad()
    })
    win.webContents.on('devtools-opened', () => {
      if (lock.held && isMainWindow(win)) win.webContents.closeDevTools()
    })
    win.on('page-title-updated', (event) => {
      if (isLocked() && isMainWindow(win)) event.preventDefault()
    })
  }
  for (const win of BrowserWindow.getAllWindows()) watchLock(win)
  app.on('browser-window-created', (event, win) => watchLock(win))
  lockOnLoad()
  ipcMain.handle(
    'app:save-text',
    (evt, file) =>
      fromMain(evt) && !isLocked() && !secure && dialogs.saveText(mainWindow(), file, t)
  )
  const pdfSaver = createPdfSaver({
    BrowserWindow,
    session,
    dialog,
    app,
    fs,
    getWindow: () => mainWindow(),
    isLocked,
    isSecure: () => secure,
    t,
    onError: (err) => report.onError(err),
    fontsDir: path.join(ROOT, 'renderer', 'fonts')
  })
  ipcMain.handle('app:save-pdf', (evt, file) => pdfSaver.save(evt, file))
  ipcMain.handle(
    'app:copy-words',
    (evt, text) => fromMain(evt) && !isLocked() && !secure && wordsClip.copy(text)
  )
  app.on('before-quit', () => wordsClip.clear())
  app.on('will-quit', () => wordsClip.clear())
  ipcMain.handle('app:save-path', (evt, name) =>
    fromMain(evt) && !isLocked() && !secure ? dialogs.savePath(mainWindow(), name) : null
  )
  ipcMain.handle(
    'app:write-image',
    (evt, data) => fromMain(evt) && !isLocked() && !secure && dialogs.writeImage(data)
  )
  ipcMain.handle(
    'app:share-link',
    (evt, link, at) =>
      fromMain(evt) && !isLocked() && !secure && dialogs.shareLink(mainWindow(), link, at)
  )
  ipcMain.handle('app:open-words-file', async (evt) => {
    if (!fromMain(evt) || secure) return null
    const file = await dialogs.openWordsFile(mainWindow(), t)
    return secure ? null : file
  })
  ipcMain.handle('app:open-image', async (evt) => {
    if (!fromMain(evt) || isLocked() || secure) return null
    const file = await dialogs.openImage(mainWindow(), t)
    return secure ? null : file
  })

  ipcMain.handle('tray:state', (evt) => (fromPopover(evt) ? popoverState() : null))
  ipcMain.on('tray:command', (evt, command) => {
    if (fromPopover(evt)) onPopoverCommand(command)
  })
  ipcMain.on('tray:resize', (evt, height) => {
    if (!fromPopover(evt)) return
    const h = Math.max(120, Math.min(720, Math.round(Number(height) || 0)))
    popover.setContentSize(POPOVER_WIDTH, h)
    place()
  })

  Menu.setApplicationMenu(buildMenu())
  createTray()
}

function isMainWindow(win) {
  const main = mainWindow()
  return !!main && !main.isDestroyed() && !win.isDestroyed() && win === main
}

function fromMain(evt) {
  const win = mainWindow()
  return !!win && !win.isDestroyed() && evt.sender === win.webContents
}

function fromPopover(evt) {
  return !!popover && !popover.isDestroyed() && evt.sender === popover.webContents
}

function clean(next) {
  if (!next || typeof next !== 'object') next = {}
  const text = (value, max = 80) => (typeof value === 'string' ? value.slice(0, max) : null)
  const me = next.me && typeof next.me === 'object' ? next.me : null
  const unread = Array.isArray(next.unread)
    ? next.unread.slice(0, 20).filter((room) => room && typeof room === 'object')
    : []
  const status = next.status && typeof next.status === 'object' ? next.status : null
  return {
    me: me && { name: text(me.name), look: Number(me.look) || 0 },
    peers: Math.max(0, Number(next.peers) || 0),
    connected: !!next.connected,
    unread: unread
      .map((room) => ({
        roomId: text(room.roomId, 128),
        name: text(room.name),
        look: Number(room.look) || 0,
        count: Math.max(0, Number(room.count) || 0)
      }))
      .filter((room) => room.roomId && room.count > 0),
    currentRoomId: text(next.currentRoomId, 128),
    currentInvite: text(next.currentInvite, 512),
    dnd: !!next.dnd,
    status: status
      ? {
          status: text(status.status, 16),
          until: Math.max(0, Number(status.until) || 0),
          now: text(status.now, 16)
        }
      : null,
    privacy: !!next.privacy,
    badge: next.badge !== false,
    keep: next.keep !== false
  }
}

function setLook(look) {
  if (!look || typeof look !== 'object') return
  if (LANGUAGES.includes(look.lang) && look.lang !== remembered) {
    remembered = look.lang
    require('./updates').rememberLanguage(look.lang)
  }
  if (LANGUAGES.includes(look.lang) && look.lang !== language) {
    language = look.lang
    if (popover && !popover.isDestroyed()) popover.webContents.reloadIgnoringCache()
  }
  if (['dark', 'light', 'system'].includes(look.theme)) {
    nativeTheme.themeSource = look.theme
    const win = mainWindow()
    if (win && !win.isDestroyed()) {
      win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#0a0912' : '#f6f5fa')
    }
  }
  if (look.words && typeof look.words === 'object') {
    const next = {}
    for (const [key, value] of Object.entries(look.words).slice(0, 10000)) {
      if (typeof value === 'string') next[String(key).slice(0, 500)] = value.slice(0, 500)
      else if (
        Array.isArray(value) &&
        value.length === 6 &&
        value.every((x) => typeof x === 'string')
      ) {
        next[String(key).slice(0, 500)] = value.map((form) => form.slice(0, 500))
      }
    }
    words = next
    Menu.setApplicationMenu(buildMenu())
    require('./notices').aboutPanel(t)
    update()
  }
}

function siteOf(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.origin : ''
  } catch {
    return ''
  }
}

function setSecure(on, room = on) {
  shielded = on === true
  secure = shielded && room === true
  updateEditMenu()
}

function updateEditMenu() {
  if (!appMenu) return
  for (const item of appMenu.items) {
    if (item.label !== t('Edit')) continue
    for (const sub of item.submenu?.items || []) {
      if (['cut', 'copy', 'paste', 'pasteAndMatchStyle'].includes(sub.role)) sub.enabled = !shielded
    }
  }
}

function openLegal(doc) {
  if (!SITE || !LEGAL.includes(doc)) return
  shell
    .openExternal(SITE + (SITE_LANGUAGES.includes(language) ? '/' + language + '/' : '/') + doc)
    .catch((err) => console.error('Could not open the page:', err.message))
}

function command(cmd) {
  if (isLocked()) return false
  if (['open-room', 'new-room', 'open-settings'].includes(cmd.type)) {
    showMainWindow()
  }
  commands.send(cmd)
  return true
}

function copyInvite() {
  if (isLocked()) return false
  if (state.currentInvite) {
    clipboard.writeText(state.currentInvite).catch(() => {})
    return true
  }
  showMainWindow()
  command({ type: 'copy-invite' })
  return false
}

function update() {
  const locked = isLocked()
  const total = lockstate.unreadShown(state, locked)
  app.setBadgeCount(state.badge ? total : 0)
  if (tray) {
    tray.setImage(trayImage(total > 0))
    tray.setToolTip(total > 0 ? t('Capy · {count} unread', { count: total }) : 'Capy')
    if (!isMac) setTrayMenu()
  }
  if (popover && !popover.isDestroyed()) popover.webContents.send('tray:state', popoverState())
}

function popoverState() {
  return lockstate.popoverView(state, { locked: isLocked(), isMac })
}

function isLocked() {
  return lock.locked
}

function isDnd() {
  return state.dnd === true
}

function lockChanged() {
  const now = isLocked()
  if (now !== shownLocked) {
    shownLocked = now
    if (now) notifications.closeNotifications()
    Menu.setApplicationMenu(buildMenu())
    const win = mainWindow()
    if (now && win && !win.isDestroyed()) win.setTitle('Capy')
  }
  update()
}

function trayImage(unread) {
  const family = isMac ? 'Template' : isWindows ? 'Windows' : 'Linux'
  const file = isMac
    ? unread
      ? 'trayUnreadTemplate.png'
      : 'trayTemplate.png'
    : `tray${family}${unread ? 'Unread' : ''}.png`
  const image = nativeImage.createFromPath(path.join(ROOT, 'build', 'tray', file))
  if (isMac) image.setTemplateImage(true)
  return image
}

function createTray() {
  try {
    tray = new Tray(trayImage(false))
  } catch (err) {
    console.error('No tray icon:', err.message)
    tray = null
    return
  }
  tray.setToolTip('Capy')
  if (isMac) {
    tray.on('click', () => togglePopover())
    tray.on('right-click', () => togglePopover())
    return
  }
  if (isWindows) tray.on('click', () => showMainWindow())
  setTrayMenu()
}

function setTrayMenu() {
  if (!tray || tray.isDestroyed() || isMac) return
  const locked = isLocked()
  const key = JSON.stringify([
    locked,
    state.dnd,
    t('Capy is locked'),
    t('Open Capy'),
    t('Do not disturb'),
    t('Quit')
  ])
  if (key === trayMenuKey) return
  trayMenuKey = key
  const open = { label: t('Open Capy'), click: () => showMainWindow() }
  const quit = { label: t('Quit'), click: () => app.quit() }
  tray.setContextMenu(
    Menu.buildFromTemplate(
      locked
        ? [
            { label: t('Capy is locked'), enabled: false },
            { type: 'separator' },
            open,
            { type: 'separator' },
            quit
          ]
        : [
            open,
            {
              label: t('Do not disturb'),
              type: 'checkbox',
              checked: state.dnd,
              click: (item) => onPopoverCommand({ type: 'toggle-dnd', value: item.checked })
            },
            { type: 'separator' },
            quit
          ]
    )
  )
}

function hasTray() {
  return !!tray && !tray.isDestroyed()
}

function keepInTray() {
  return state.keep
}

function createPopover() {
  popover = new BrowserWindow({
    width: POPOVER_WIDTH,
    height: 420,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    type: 'panel',
    transparent: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'tray-preload.js'),
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true
    }
  })
  popover.on('blur', () => hidePopover())
  popover.on('closed', () => {
    popover = null
  })
  popover.loadFile(path.join(ROOT, 'renderer', 'tray', 'index.html'))
}

function togglePopover() {
  if (popover && popover.isVisible()) {
    hidePopover()
    return
  }
  if (!popover) createPopover()
  place()
  popover.webContents.send('tray:state', popoverState())
  popover.show()
}

function hidePopover() {
  if (popover && !popover.isDestroyed() && popover.isVisible()) popover.hide()
}

function place() {
  if (!popover || !tray) return
  const icon = tray.getBounds()
  const anchor = icon.width > 0 ? icon : { ...screen.getCursorScreenPoint(), width: 0, height: 0 }
  const area = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y }).workArea
  const [width, height] = popover.getSize()
  let x = Math.round(anchor.x + anchor.width / 2 - width / 2)
  x = Math.max(area.x + 4, Math.min(x, area.x + area.width - width - 4))
  const below = anchor.y < area.y + area.height / 2
  const y = below ? anchor.y + anchor.height + 4 : anchor.y - height - 4
  popover.setPosition(x, Math.round(y))
}

function onPopoverCommand(cmd) {
  if (!cmd || typeof cmd !== 'object') return
  if (!lockstate.popoverAllowed(cmd.type, isLocked())) return
  switch (cmd.type) {
    case 'open-room':
      hidePopover()
      if (typeof cmd.roomId === 'string') command({ type: 'open-room', roomId: cmd.roomId })
      break
    case 'new-room':
    case 'open-settings':
      hidePopover()
      command({ type: cmd.type })
      break
    case 'copy-invite':
      if (!copyInvite()) hidePopover()
      break
    case 'toggle-dnd':
      state = { ...state, dnd: !!cmd.value }
      command({ type: 'toggle-dnd', value: !!cmd.value })
      update()
      break
    case 'toggle-privacy':
      command({ type: 'toggle-privacy' })
      break
    case 'set-status':
      command({ type: 'set-status', status: cmd.status, until: Number(cmd.until) || 0 })
      break
    case 'open-status':
      hidePopover()
      command({ type: 'open-status' })
      break
    case 'open':
      hidePopover()
      showMainWindow()
      break
    case 'quit':
      hidePopover()
      app.quit()
      break
    case 'close':
      hidePopover()
      break
  }
}

function buildMenu() {
  const template = menuTemplate({
    t,
    locked: isLocked(),
    site: SITE,
    command,
    copyInvite,
    showWindow: () => showMainWindow(),
    openLegal
  })
  appMenu = Menu.buildFromTemplate(template)
  updateEditMenu()
  return appMenu
}

function say(title, body) {
  notifications.say(title, body, () => showMainWindow())
}

function notify(options) {
  if (!options || typeof options !== 'object') return
  const win = mainWindow()
  if (
    !isMac &&
    options.show === true &&
    !state.dnd &&
    win &&
    !win.isDestroyed() &&
    !win.isVisible()
  ) {
    showMainWindow({ inactive: true })
  }
  if (!app.isPackaged || !Notification.isSupported() || state.dnd) return
  if (isLocked()) return notifications.lockedNotice(options, () => showMainWindow())
  const roomId = typeof options.roomId === 'string' ? options.roomId : null
  const meeting = notifications.meetingOf(options.meeting)
  const ways = { show: () => showMainWindow(), command, t }
  if (roomId && meeting) return notifications.remind(options, roomId, meeting, ways)
  if (roomId && options.lobby === true) {
    return notifications.openNotice(options, { type: 'open-call', roomId }, ways)
  }
  if (roomId && options.panel === 'decisions') {
    const callId = notifications.idOf(options.callId)
    return notifications.openNotice(
      options,
      { type: 'open-panel', roomId, panel: 'decisions', callId },
      ways
    )
  }
  notifications.roomNotice(options, roomId, ways)
}

function canPromptTouchID() {
  return isMac && typeof systemPreferences.canPromptTouchID === 'function'
    ? systemPreferences.canPromptTouchID()
    : false
}

// Touch ID still there after an error means the person refused it, in any language; LAError's English words catch a lockout too
const TOUCH_REFUSED = /cancel|fallback|retry limit|valid credentials|not successful|locked out/i

async function promptTouchID(reason) {
  if (!canPromptTouchID()) return { ok: false, cancelled: false }
  try {
    await systemPreferences.promptTouchID(String(reason || 'unlock Capy').slice(0, 120))
    return { ok: true, cancelled: false }
  } catch (err) {
    return {
      ok: false,
      cancelled: canPromptTouchID() || TOUCH_REFUSED.test(String(err?.message || ''))
    }
  }
}

const refused = { ok: false, waitMs: 0, left: 0 }

function pinLock() {
  if (!pins) {
    pins = createPinLock({
      file: path.join(app.getPath('userData'), PIN_FILE),
      seal: keychainSeal(safeStorage)
    })
  }
  return pins
}

async function pinCall(fn, opens = false) {
  try {
    const result = await fn(pinLock())
    if (opens && result?.ok === true) unlock()
    return result
  } catch {
    return { ...refused, failed: true }
  }
}

function lockWindow() {
  lock.lock()
  const win = mainWindow()
  if (win && !win.isDestroyed()) win.webContents.closeDevTools()
  lockChanged()
  return true
}

function unlock() {
  if (!lock.held) return
  lock.unlock()
  lockChanged()
}

function workerSpawned() {
  lock.spawned()
}

function onWorkerData(data) {
  const said = lockstate.identityOf(data)
  if (said !== null) {
    const was = isLocked()
    lock.identity(said)
    if (isLocked() !== was) lockChanged()
    return
  }
  const why = lockstate.pinResetOf(data)
  if (why) pinReset(why).catch(() => {})
}

async function pinReset(why) {
  const forgot = await pinCall((pin) => pin.forget())
  if (forgot !== true) console.error('The PIN record could not be removed')
  unlock()
  const win = mainWindow()
  if (win && !win.isDestroyed()) win.webContents.send('app:command', { type: 'pin-reset', why })
}

function destroy() {
  if (popover && !popover.isDestroyed()) popover.destroy()
  if (tray) tray.destroy()
  tray = null
}

module.exports = {
  init,
  destroy,
  setSecure,
  t,
  hasTray,
  keepInTray,
  say,
  isLocked,
  isDnd,
  workerSpawned,
  onWorkerData
}
