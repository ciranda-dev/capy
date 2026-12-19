// The system's file dialogs and the clipboard's picture, for the window: it gets a path or a yes
const { app, dialog, shell, nativeImage, clipboard, ClipboardItem, ShareMenu } = require('electron') // ShareMenu: macOS only
const fs = require('fs')
const path = require('path')
const { fileNameOf } = require('./savepdf')

const isMac = process.platform === 'darwin'

// made first, so there's always a folder to show
async function showLog(log) {
  if (!log?.dir) return false
  try {
    fs.mkdirSync(log.dir, { recursive: true })
    if (fs.existsSync(log.file)) {
      shell.showItemInFolder(log.file)
      return true
    }
    return (await shell.openPath(log.dir)) === ''
  } catch {
    return false
  }
}

// Nothing is written before the person picks where; resolves true once written, false when cancelled
const MAX_TEXT = 8 * 1024 * 1024 // characters: a six-hour call's transcript fits many times over
const TEXT_KINDS = {
  txt: (t) => t('Text file'),
  md: (t) => t('Markdown document'),
  csv: (t) => t('CSV file')
}

async function saveText(win, file, t) {
  const text = typeof file?.text === 'string' ? file.text : null
  const name = fileNameOf(file?.name)
  const kind = /\.(txt|md|csv)$/.exec(name)?.[1]
  if (text === null || text.length > MAX_TEXT || !kind || !/^[^.].{0,198}$/.test(name)) return false
  const label = (value) => (typeof value === 'string' ? value.slice(0, 200) : undefined)
  let folder = ''
  try {
    folder = app.getPath('documents')
  } catch {} // the OS picks one
  const options = {
    title: label(file.title),
    message: label(file.message), // macOS shows it in the panel
    defaultPath: folder ? path.join(folder, name) : name,
    filters: [{ name: TEXT_KINDS[kind](t), extensions: [kind] }],
    // Windows keeps it off its recent documents
    properties: ['createDirectory', 'showOverwriteConfirmation', 'dontAddToRecent']
  }
  const { canceled, filePath } =
    win && !win.isDestroyed()
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
  if (canceled || !filePath) return false
  await fs.promises.writeFile(filePath, text, { encoding: 'utf8', mode: 0o600 })
  await fs.promises.chmod(filePath, 0o600).catch(() => {}) // a file it replaced kept its mode
  return true
}

// Main never opens the file: the worker reads it
async function openWordsFile(win, t) {
  // Electron 43's dialog starts in Downloads otherwise
  let folder = ''
  try {
    folder = app.getPath('documents')
  } catch {} // the OS picks one
  const options = {
    defaultPath: folder || undefined,
    filters: [{ name: t('Text file'), extensions: ['txt'] }],
    properties: ['openFile', 'dontAddToRecent']
  }
  const { canceled, filePaths } =
    win && !win.isDestroyed()
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
  const file = !canceled && Array.isArray(filePaths) ? filePaths[0] : null
  return typeof file === 'string' && path.isAbsolute(file) ? file : null
}

async function openImage(win, t) {
  let folder = ''
  try {
    folder = app.getPath('pictures')
  } catch {} // the OS picks one
  const options = {
    defaultPath: folder || undefined,
    filters: [{ name: t('Pictures'), extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic'] }],
    properties: ['openFile', 'dontAddToRecent']
  }
  const { canceled, filePaths } =
    win && !win.isDestroyed()
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
  const file = !canceled && Array.isArray(filePaths) ? filePaths[0] : null
  return typeof file === 'string' && path.isAbsolute(file) ? file : null
}

async function savePath(win, name) {
  const clean =
    typeof name === 'string' ? name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').slice(0, 200) : ''
  let folder = ''
  try {
    folder = app.getPath('downloads')
  } catch {} // the OS picks one
  const options = {
    defaultPath: folder && clean ? path.join(folder, clean) : clean || undefined,
    properties: ['createDirectory', 'showOverwriteConfirmation']
  }
  const { canceled, filePath } =
    win && !win.isDestroyed()
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
  return canceled || !filePath ? null : filePath
}

// Decoded first and written as the PNG of what was decoded, so only a picture goes
async function writeImage(data) {
  if (typeof data !== 'string' || data.length === 0) return false
  try {
    const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
    if (image.isEmpty()) return false
    const png = new Blob([image.toPNG()], { type: 'image/png' })
    await clipboard.write([new ClipboardItem({ 'image/png': png })])
    return true
  } catch {
    return false
  }
}

// a device link only, on macOS's share sheet: Capy sends it nowhere itself
const DEVICE_LINK = /^capy:\/\/device\/[ybndrfg8ejkmcpqxot1uwisza345h769]{1,1000}$/
function shareLink(win, link, at) {
  if (!isMac || typeof ShareMenu !== 'function') return false
  if (typeof link !== 'string' || link.length > 1100 || !DEVICE_LINK.test(link)) return false
  if (!win || win.isDestroyed()) return false
  const options = { window: win }
  const x = Math.round(Number(at?.x))
  const y = Math.round(Number(at?.y))
  if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0) Object.assign(options, { x, y })
  try {
    new ShareMenu({ texts: [link] }).popup(options)
    return true
  } catch {
    return false
  }
}

module.exports = { showLog, saveText, openWordsFile, openImage, savePath, writeImage, shareLink }
