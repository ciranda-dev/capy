const { contextBridge, ipcRenderer, webUtils } = require('electron')

// The worker's bytes as a Uint8Array over the same memory: the sandboxed preload has no Buffer,
// and the page gets a Uint8Array across the context bridge either way
function toBytes(data) {
  if (data === null || data === undefined || typeof data === 'number') return data
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

// The dev switch CAPY_LOG_IPC=1 (main.js passes it as an argument): the console shows whole
// worker messages instead of their types (renderer/js/bus.js)
const logIpc = process.argv.includes('--capy-log-ipc')

contextBridge.exposeInMainWorld('bridge', {
  logIpc,
  pkg() {
    return ipcRenderer.sendSync('pkg')
  },
  applyUpdate: () => ipcRenderer.invoke('pear:applyUpdate'),
  // The main worker gave up coming back by itself (electron/revive.js): start it again; or one
  // that never booted is stopped and started again ("Capy couldn't start")
  restartWorker: () => ipcRenderer.invoke('pear:restartWorker'),
  appAfterUpdate: () => ipcRenderer.invoke('app:afterUpdate'),
  // The update that restarts by itself (electron/autoupdate.js): what the window knows that holds
  // it (a call, a ring, a recording), and Not now or its state
  autoUpdateFacts: (facts) => ipcRenderer.send('app:auto-update-facts', facts),
  autoUpdate: (action) => ipcRenderer.invoke('app:auto-update', action),
  // The app moved where it can update itself (Applications, or ~/Applications for an AppImage);
  // it relaunches from there
  moveApp: () => ipcRenderer.invoke('app:move-app'),
  startWorker: (specifier) => ipcRenderer.invoke('pear:startWorker', specifier),
  // Ends the PDF worker's process (main lets a window stop that one worker and no other);
  // resolves true once it exited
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
  // A picked or dropped file's path on disk, for the worker to read it, as the docs' file sharing
  // does; '' for a file that isn't on disk (pasted from the clipboard)
  pathForFile: (file) => webUtils.getPathForFile(file),
  onAppClosing: (listener) => {
    const wrap = () => listener()
    ipcRenderer.on('app:closing', wrap)
    return () => ipcRenderer.removeListener('app:closing', wrap)
  },
  // The menu bar, the Dock and notifications (electron/shell.js)
  platform: process.platform,
  setAppState: (state) => ipcRenderer.send('app:state', state),
  // Windows and Linux: { keeps, tray }, whether closing the window keeps Capy in a tray here and
  // whether a tray is there; main answers only for Capy's own window
  keepInfo: () => ipcRenderer.invoke('app:keep-info'),
  // In a snap, { name, connected }: its name and which of its audio-record, camera and
  // password-manager-service plugs are connected (null: snapctl couldn't say), asked each time;
  // null outside a snap
  snapAccess: () => ipcRenderer.invoke('app:snap-access'),
  // Settings → Appearance: { theme: 'dark' | 'light' | 'system', words } (electron/shell.js)
  setLook: (look) => ipcRenderer.send('app:look', look),
  // The Terms of Use or the Privacy Policy ('terms' | 'privacy'), on the website, in the browser
  openLegal: (doc) => ipcRenderer.send('app:open-legal', doc),
  // Settings → About → Open-source licenses (electron/notices.js): the notices this app was
  // packaged with ({ app, sections, texts }, null when there are none), and one of its two files
  // in the system's viewer ('notices' | 'chromium' → { ok, path? })
  licenses: () => ipcRenderer.invoke('app:licenses'),
  openNotice: (which) => ipcRenderer.invoke('app:open-notice', which),
  // A link from a message, in the default browser (electron/shell.js, checked by
  // electron/links.js: http or https only); true once the system took it
  openLink: (url) => ipcRenderer.invoke('app:open-link', url),
  // "Save as a text file" (the recovery words): { name, text, title, message } through the
  // system's save dialog (electron/dialogs.js); true once written, false when cancelled. Also a
  // call's transcript and notes (.txt, .md) and the Tasks and Decisions panels (.md, .csv)
  saveTextFile: (file) => ipcRenderer.invoke('app:save-text', file),
  // A call's notes as a PDF ({ name, html, footer: { left, page }, rtl }), drawn in main in a
  // hidden window with no network (electron/savepdf.js), then the system's save dialog.
  // `onPrinted()` is called once it is drawn and the dialog opens. Resolves { ok: true } once
  // written, or { ok: false, reason: 'refused' | 'busy' | 'cancelled' | 'failed' }
  savePdf: (file, onPrinted) => {
    const printed = () => {
      if (typeof onPrinted === 'function') onPrinted()
    }
    ipcRenderer.once('app:pdf-printed', printed)
    return ipcRenderer
      .invoke('app:save-pdf', file)
      .finally(() => ipcRenderer.removeListener('app:pdf-printed', printed))
  },
  // "Copy words" (Settings → Recovery words): the 24 words on the clipboard, which main clears a
  // minute later if they are still there (electron/wordsclip.js); true once copied
  copyWords: (text) => ipcRenderer.invoke('app:copy-words', text),
  // Where to save a big file, through the system's save dialog (electron/dialogs.js): its path,
  // which the worker writes to, or null when cancelled
  chooseSavePath: (name) => ipcRenderer.invoke('app:save-path', name),
  // Add a device's Share, on macOS: a capy://device link on the system's share sheet, at { x, y }
  // in the window (Share's place); true once it is up. Where it goes is the person's pick there.
  // Elsewhere there is no sheet: false, and the window shows Copy alone
  shareLink: (link, at) => ipcRenderer.invoke('app:share-link', link, at),
  // The capy:// link the system opened Capy with (capy://join/<invite>), once: the window takes
  // it when the chats show and fills the Join dialog with it (electron/link.js). A kind, 'join' or
  // 'device' (capy://device/<invite>, onboarding's), takes only a link of that kind and leaves
  // any other waiting; none takes whatever waits. Null while Capy is locked
  takeInviteLink: (kind) => ipcRenderer.invoke('app:take-link', kind),
  // The recovery words' .txt, through the system's open dialog (electron/dialogs.js): its path,
  // which the worker reads (main and the window never do), or null when cancelled or while a
  // secure room is on screen
  openWordsFile: () => ipcRenderer.invoke('app:open-words-file'),
  // A picture of your own for the background in calls, through the system's open dialog: its
  // path, which the worker reads and re-encodes, or null
  openImage: () => ipcRenderer.invoke('app:open-image'),
  onAppCommand: (listener) => {
    const wrap = (evt, command) => listener(command)
    ipcRenderer.on('app:command', wrap)
    return () => ipcRenderer.removeListener('app:command', wrap)
  },
  notify: (options) => ipcRenderer.send('app:notify', options),
  // A call rings here, or stopped ringing (renderer/js/views/call/ring.js): while the window
  // isn't focused, main bounces the Dock or flashes the taskbar button until it stops
  // (electron/attention.js)
  ringing: (on) => ipcRenderer.send('app:ringing', on === true),
  canPromptTouchID: () => ipcRenderer.invoke('app:canPromptTouchID'),
  promptTouchID: (reason) => ipcRenderer.invoke('app:promptTouchID', reason),
  // The PIN lock (electron/pin.js in main): the PIN goes to main and no further. Status is
  // { set, broken, waitMs, left, keychain }; a try answers { ok, waitMs, left } (and broken when
  // the record can't be read). lock() says the window is behind the lock: main keeps DevTools
  // shut, and while someone is signed in nothing outside the lock screen works, until a right PIN
  // or Touch ID opens it. The window can't open it otherwise (lock(false) does nothing): a
  // sign-in, or the worker's word that the PIN may go (app:command { type: 'pin-reset', why }),
  // opens it in main
  lock: (on = true) => ipcRenderer.invoke('app:lock', on !== false),
  pinStatus: () => ipcRenderer.invoke('app:pin-status'),
  pinSet: (pin) => ipcRenderer.invoke('app:pin-set', pin),
  pinVerify: (pin) => ipcRenderer.invoke('app:pin-verify', pin),
  pinChange: (current, next) => ipcRenderer.invoke('app:pin-change', current, next),
  pinRemove: (current) => ipcRenderer.invoke('app:pin-remove', current),
  // Sharing a screen in a call (electron/screen.js): whose picker it is ('system' on macOS 15 and
  // later, else 'capy'), what can be shared, picking one (the next getDisplayMedia gets it, or
  // 'system' / 'none'), and macOS's Screen Recording permission
  screenPicker: () => ipcRenderer.invoke('screen:picker'),
  screenSources: () => ipcRenderer.invoke('screen:sources'),
  chooseScreen: (id) => ipcRenderer.invoke('screen:choose', id),
  screenAccess: () => ipcRenderer.invoke('screen:access'),
  openScreenSettings: () => ipcRenderer.invoke('screen:openSettings'),
  // Presenting a PDF in a call (electron/pdf.js): the system's open dialog, whose path the window
  // hands the PDF worker ('/workers/pdf.js'), which reads the document and draws its pages
  pdfPick: (words) => ipcRenderer.invoke('pdf:pick', words),
  // A room's Files (electron/files.js): the system's dialogs for what to upload ({ folder, title }
  // → paths) and where a download goes ({ name, folder, title } → a path or null), and a saved
  // one shown in its folder (only a place those dialogs gave)
  pickRoomFiles: (options) => ipcRenderer.invoke('files:pick', options),
  roomFileSaveTo: (options) => ipcRenderer.invoke('files:save-to', options),
  showInFolder: (place) => ipcRenderer.invoke('files:show', place),
  // A secure room is on screen (electron/secure.js): every window out of screenshots, recordings
  // and shares, and DevTools closed; and its notifications, gone
  // on: out of screenshots; room: because a secure room is on screen, not only the words
  setSecure: (on, room = on) => ipcRenderer.invoke('secure:protect', !!on, !!on && !!room),
  clearNotifications: (roomId) => ipcRenderer.send('app:clearNotifications', roomId),
  // The right-click menu (electron/contextmenu.js): the window says what the right-click found,
  // main shows the system's menu, and the item picked comes back here
  showContextMenu: (request) => ipcRenderer.invoke('app:context-menu', request),
  onContextCommand: (listener) => {
    const wrap = (evt, command) => listener(command)
    ipcRenderer.on('app:context-command', wrap)
    return () => ipcRenderer.removeListener('app:context-command', wrap)
  },
  // A photo on the clipboard, as the PNG the window drew
  writeImage: (data) => ipcRenderer.invoke('app:write-image', data),
  // Bug reports (electron/report.js): what the report's diagnostics say of this app and system,
  // the main process's uncaught errors (kept, and as they happen), and a screenshot of the window
  // when the person asks for one (null while a secure room is open)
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
  // The log on disk (electron/log.js): its folder in the system's file manager, and its redacted
  // tail with the versions, for "Capy couldn't start" and Settings → Help & feedback
  showLog: () => ipcRenderer.invoke('app:show-log'),
  diagnostics: () => ipcRenderer.invoke('app:diagnostics')
})
