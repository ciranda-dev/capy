const { contextBridge, ipcRenderer, webUtils } = require('electron')

function toBytes(data) {
  if (data === null || data === undefined || typeof data === 'number') return data
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

const logIpc = process.argv.includes('--capy-log-ipc')

contextBridge.exposeInMainWorld('bridge', {
  logIpc,
  pkg() {
    return ipcRenderer.sendSync('pkg')
  },
  applyUpdate: () => ipcRenderer.invoke('pear:applyUpdate'),
  restartWorker: () => ipcRenderer.invoke('pear:restartWorker'),
  appAfterUpdate: () => ipcRenderer.invoke('app:afterUpdate'),
  relaunch: () => ipcRenderer.invoke('app:relaunch'),
  autoUpdateFacts: (facts) => ipcRenderer.send('app:auto-update-facts', facts),
  autoUpdate: (action) => ipcRenderer.invoke('app:auto-update', action),
  moveApp: () => ipcRenderer.invoke('app:move-app'),
  startWorker: (specifier) => ipcRenderer.invoke('pear:startWorker', specifier),
  stopWorker: (specifier) => ipcRenderer.invoke('pear:stopWorker', specifier),
  onWorkerStdout: (specifier, listener) => {
    const wrap = (evt, data) => listener(toBytes(data))
    ipcRenderer.on('pear:worker:stdout:' + specifier, wrap)
    return () => ipcRenderer.removeListener('pear:worker:stdout:' + specifier, wrap)
  },
  onWorkerStderr: (specifier, listener) => {
    const wrap = (evt, data) => listener(toBytes(data))
    ipcRenderer.on('pear:worker:stderr:' + specifier, wrap)
    return () => ipcRenderer.removeListener('pear:worker:stderr:' + specifier, wrap)
  },
  onWorkerIPC: (specifier, listener) => {
    const wrap = (evt, data) => listener(toBytes(data))
    ipcRenderer.on('pear:worker:ipc:' + specifier, wrap)
    return () => ipcRenderer.removeListener('pear:worker:ipc:' + specifier, wrap)
  },
  onWorkerExit: (specifier, listener) => {
    const wrap = (evt, code) => listener(code)
    ipcRenderer.on('pear:worker:exit:' + specifier, wrap)
    return () => ipcRenderer.removeListener('pear:worker:exit:' + specifier, wrap)
  },
  writeWorkerIPC: (specifier, data) => {
    return ipcRenderer.invoke('pear:worker:writeIPC:' + specifier, data)
  },
  pathForFile: (file) => webUtils.getPathForFile(file),
  onAppClosing: (listener) => {
    const wrap = () => listener()
    ipcRenderer.on('app:closing', wrap)
    return () => ipcRenderer.removeListener('app:closing', wrap)
  },
  platform: process.platform,
  setAppState: (state) => ipcRenderer.send('app:state', state),
  keepInfo: () => ipcRenderer.invoke('app:keep-info'),
  snapAccess: () => ipcRenderer.invoke('app:snap-access'),
  // Settings → Privacy & security → AI tools: { command, args } an AI tool runs to read the rooms
  // shared with it (electron/mcp.js)
  mcpCommand: () => ipcRenderer.invoke('app:mcp-command'),
  setLook: (look) => ipcRenderer.send('app:look', look),
  openLegal: (doc) => ipcRenderer.send('app:open-legal', doc),
  licenses: () => ipcRenderer.invoke('app:licenses'),
  extension: () => ipcRenderer.invoke('app:extension'),
  openNotice: (which) => ipcRenderer.invoke('app:open-notice', which),
  openLink: (url) => ipcRenderer.invoke('app:open-link', url),
  saveTextFile: (file) => ipcRenderer.invoke('app:save-text', file),
  savePdf: (file, onPrinted) => {
    const printed = () => {
      if (typeof onPrinted === 'function') onPrinted()
    }
    ipcRenderer.once('app:pdf-printed', printed)
    return ipcRenderer
      .invoke('app:save-pdf', file)
      .finally(() => ipcRenderer.removeListener('app:pdf-printed', printed))
  },
  copyWords: (text) => ipcRenderer.invoke('app:copy-words', text),
  chooseSavePath: (name) => ipcRenderer.invoke('app:save-path', name),
  shareLink: (link, at) => ipcRenderer.invoke('app:share-link', link, at),
  takeInviteLink: (kind) => ipcRenderer.invoke('app:take-link', kind),
  openWordsFile: () => ipcRenderer.invoke('app:open-words-file'),
  openImage: () => ipcRenderer.invoke('app:open-image'),
  onAppCommand: (listener) => {
    const wrap = (evt, command) => listener(command)
    ipcRenderer.on('app:command', wrap)
    return () => ipcRenderer.removeListener('app:command', wrap)
  },
  commandsReady: () => ipcRenderer.send('app:commands-ready'),
  notify: (options) => ipcRenderer.send('app:notify', options),
  ringing: (on) => ipcRenderer.send('app:ringing', on === true),
  floatBack: () => ipcRenderer.send('app:float-back'),
  callAwake: (on) => ipcRenderer.send('call:awake', on),
  callKeys: (keys) => ipcRenderer.invoke('call:keys', keys),
  freeShortcut: (accelerator) => ipcRenderer.invoke('call:free-shortcut', accelerator),
  talkAccess: (ask) => ipcRenderer.invoke('call:talk-access', ask === true),
  onCallKey: (listener) => {
    const wrap = (evt, key) => listener(key)
    ipcRenderer.on('call:key', wrap)
    return () => ipcRenderer.removeListener('call:key', wrap)
  },
  canPromptTouchID: () => ipcRenderer.invoke('app:canPromptTouchID'),
  promptTouchID: (reason) => ipcRenderer.invoke('app:promptTouchID', reason),
  lock: (on = true) => ipcRenderer.invoke('app:lock', on !== false),
  pinStatus: () => ipcRenderer.invoke('app:pin-status'),
  pinSet: (pin) => ipcRenderer.invoke('app:pin-set', pin),
  pinVerify: (pin) => ipcRenderer.invoke('app:pin-verify', pin),
  pinChange: (current, next) => ipcRenderer.invoke('app:pin-change', current, next),
  pinRemove: (current) => ipcRenderer.invoke('app:pin-remove', current),
  pinOpenDamaged: () => ipcRenderer.invoke('app:pin-open-damaged'),
  screenPicker: () => ipcRenderer.invoke('screen:picker'),
  screenSources: () => ipcRenderer.invoke('screen:sources'),
  chooseScreen: (id, sound) => ipcRenderer.invoke('screen:choose', id, sound === true),
  screenAccess: () => ipcRenderer.invoke('screen:access'),
  openScreenSettings: () => ipcRenderer.invoke('screen:openSettings'),
  mediaAccess: (kinds) => ipcRenderer.invoke('media:access', kinds),
  inkOpen: (where) => ipcRenderer.invoke('ink:open', where),
  inkPaint: (message) => ipcRenderer.send('ink:paint', message),
  inkTool: (state) => ipcRenderer.send('ink:tool', state),
  inkClose: () => ipcRenderer.send('ink:close'),
  onInkDrawn: (listener) => {
    const wrap = (evt, ink) => listener(ink)
    ipcRenderer.on('ink:drawn', wrap)
    return () => ipcRenderer.removeListener('ink:drawn', wrap)
  },
  onInkTool: (listener) => {
    const wrap = (evt, state) => listener(state)
    ipcRenderer.on('ink:tool', wrap)
    return () => ipcRenderer.removeListener('ink:tool', wrap)
  },
  pdfPick: (words) => ipcRenderer.invoke('pdf:pick', words),
  pickRoomFiles: (options) => ipcRenderer.invoke('files:pick', options),
  roomFileSaveTo: (options) => ipcRenderer.invoke('files:save-to', options),
  showInFolder: (place) => ipcRenderer.invoke('files:show', place),
  setSecure: (on, room = on) => ipcRenderer.invoke('secure:protect', !!on, !!on && !!room),
  clearNotifications: (roomId) => ipcRenderer.send('app:clearNotifications', roomId),
  showContextMenu: (request) => ipcRenderer.invoke('app:context-menu', request),
  onContextCommand: (listener) => {
    const wrap = (evt, command) => listener(command)
    ipcRenderer.on('app:context-command', wrap)
    return () => ipcRenderer.removeListener('app:context-command', wrap)
  },
  writeImage: (data) => ipcRenderer.invoke('app:write-image', data),
  arch: process.arch,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    os: typeof process.getSystemVersion === 'function' ? process.getSystemVersion() : ''
  },
  mainErrors: () => ipcRenderer.invoke('report:errors'),
  onMainError: (listener) => {
    const wrap = (evt, entry) => listener(entry)
    ipcRenderer.on('app:error', wrap)
    return () => ipcRenderer.removeListener('app:error', wrap)
  },
  captureWindow: () => ipcRenderer.invoke('report:capture'),
  showLog: () => ipcRenderer.invoke('app:show-log'),
  diagnostics: () => ipcRenderer.invoke('app:diagnostics')
})
