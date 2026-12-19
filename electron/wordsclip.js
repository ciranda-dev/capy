const crypto = require('crypto')

const CLEAR_AFTER = 60 * 1000
const WORDS = /^[a-z]{3,8}( [a-z]{3,8}){23}$/

const raw = (name) => `electron application/osclipboard;format="${name}"`
const NO = '\u0000'.repeat(4)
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
  let held = null

  async function copy(text) {
    if (typeof text !== 'string' || !WORDS.test(text)) return false
    await write(text)
    if (held) timers.clearTimeout(held.timer)
    held = { hash: hashOf(text), timer: timers.setTimeout(clear, ms) }
    return true
  }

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
