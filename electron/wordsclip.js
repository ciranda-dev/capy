// The 24 words on the clipboard: Settings → Recovery words' Copy words, the one place that copies them. Main
// writes them, as a window in the background can't, and a minute later clears the clipboard if it still holds them
// (quitting Capy clears them too); something copied meanwhile is left alone. Only a hash is kept meanwhile. Pure,
// no Electron (test/wordsclip.js): electron/shell.js hands it Electron's clipboard and ClipboardItem.
//
// Electron 44's clipboard writes a ClipboardItem's every type in one commit, so the words go with the markers
// Chromium writes for a copied password: nspasteboard.org's ConcealedType and TransientType on a Mac,
// CanIncludeInClipboardHistory and CanUploadToCloudClipboard set to 0 on Windows, KDE's password manager hint on
// Linux. Electron can't keep them off a Mac's Universal Clipboard (NSPasteboardContentsCurrentHostOnly): its API
// never asks for it
const crypto = require('crypto')

const CLEAR_AFTER = 60 * 1000 // ms
// The words as Settings copies them: 24 of the list's lowercase words, one space apart
const WORDS = /^[a-z]{3,8}( [a-z]{3,8}){23}$/

// A platform's clipboard format, raw, as Electron's ClipboardItem names it
const raw = (name) => `electron application/osclipboard;format="${name}"`
const NO = '\u0000'.repeat(4) // a DWORD of 0, Windows' "no": a string goes as its UTF-8 bytes
const MARKERS = {
  darwin: () => ({
    [raw('org.nspasteboard.ConcealedType')]: '',
    [raw('org.nspasteboard.TransientType')]: ''
  }),
  win32: () => ({
    [raw('CanIncludeInClipboardHistory')]: NO,
    [raw('CanUploadToCloudClipboard')]: NO
  }),
  linux: () => ({ [raw('x-kde-passwordManagerHint')]: 'secret' })
}

function createWordsClip({
  clipboard,
  ClipboardItem = null,
  platform = globalThis.process?.platform ?? '',
  ms = CLEAR_AFTER,
  timers = globalThis
}) {
  let held = null // { hash, timer }: the words this put there, until they go

  // Resolves true once the words are on the clipboard; false for anything that isn't them
  async function copy(text) {
    if (typeof text !== 'string' || !WORDS.test(text)) return false
    await write(text)
    if (held) timers.clearTimeout(held.timer)
    held = { hash: hashOf(text), timer: timers.setTimeout(clear, ms) }
    return true
  }

  // In one write and nothing after it: each write is a new clipboard, so a marker written apart
  // would replace the words. The words alone where the markers can't go (SECURITY.md)
  async function write(text) {
    const markers = MARKERS[platform]
    if (markers && ClipboardItem && typeof clipboard.write === 'function') {
      try {
        await clipboard.write([new ClipboardItem({ 'text/plain': text, ...markers() })])
        return
      } catch {}
    }
    await clipboard.writeText(text)
  }

  // The clipboard cleared if it still holds the words put there; resolves whether it was
  async function clear() {
    if (!held) return false
    timers.clearTimeout(held.timer)
    const { hash } = held
    held = null
    try {
      if (hashOf(String((await clipboard.readText()) ?? '')) !== hash) return false
      clipboard.clear()
      return true
    } catch {
      return false
    }
  }

  return { copy, clear, waiting: () => held !== null }
}

function hashOf(text) {
  return crypto.createHash('sha256').update(text).digest('hex')
}

module.exports = { createWordsClip, CLEAR_AFTER, MARKERS }
