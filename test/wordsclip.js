// The 24 words on the clipboard: Settings → Recovery words' Copy words goes through main
// (electron/wordsclip.js), which clears the clipboard a minute later if it still holds them, and
// when Capy quits before that; something copied meanwhile is left alone. They go with the markers
// that keep them out of clipboard managers and histories, in the same write (Electron 45's promise
// clipboard)
const test = require('brittle')
const { createWordsClip, CLEAR_AFTER, MARKERS } = require('../electron/wordsclip')

const WORDS = Array.from({ length: 24 }, (_, i) => 'word' + String.fromCharCode(97 + i)).join(' ')
const raw = (name) => `electron application/osclipboard;format="${name}"`

// Electron 45's ClipboardItem: the types and what each holds
class FakeItem {
  constructor(items) {
    this.items = { ...items }
  }

  get types() {
    return Object.keys(this.items)
  }
}

// Electron 45's clipboard, which answers in promises, and timers moved by hand
function fakes() {
  const clipboard = { text: '', types: [], cleared: 0, writes: [] }
  clipboard.writeText = async (text) => {
    await null
    clipboard.writes.push('writeText')
    clipboard.text = text
    clipboard.types = ['text/plain']
  }
  clipboard.write = async (items) => {
    await null
    clipboard.writes.push('write')
    if (items.length !== 1 || !(items[0] instanceof FakeItem)) throw new TypeError('one item')
    clipboard.text = items[0].items['text/plain'] ?? ''
    clipboard.types = items[0].types
    clipboard.items = items[0].items
  }
  clipboard.readText = () => Promise.resolve(clipboard.text)
  clipboard.clear = () => {
    clipboard.text = ''
    clipboard.types = []
    clipboard.cleared++
  }
  const timers = { due: new Map(), next: 1 }
  timers.setTimeout = (fn, ms) => {
    const id = timers.next++
    timers.due.set(id, { fn, ms })
    return id
  }
  timers.clearTimeout = (id) => timers.due.delete(id)
  timers.run = async () => {
    for (const [id, { fn }] of [...timers.due]) {
      timers.due.delete(id)
      await fn()
    }
  }
  return { clipboard, timers }
}

const make = (clipboard, timers, platform = 'darwin') =>
  createWordsClip({ clipboard, ClipboardItem: FakeItem, platform, timers })

test('should clear the words from the clipboard a minute later', async (t) => {
  const { clipboard, timers } = fakes()
  const clip = make(clipboard, timers)
  t.is(CLEAR_AFTER, 60000)
  t.ok(await clip.copy(WORDS))
  t.is(clipboard.text, WORDS)
  t.ok(clip.waiting())
  t.alike(
    [...timers.due.values()].map((timer) => timer.ms),
    [60000],
    'one minute'
  )
  await timers.run()
  t.is(clipboard.text, '', 'gone')
  t.is(clipboard.cleared, 1)
  t.absent(clip.waiting())
  t.absent(await clip.clear(), 'nothing left to clear')
})

test('should leave what was copied after the words alone', async (t) => {
  const { clipboard, timers } = fakes()
  const clip = make(clipboard, timers)
  await clip.copy(WORDS)
  clipboard.text = 'a link copied since'
  await timers.run()
  t.is(clipboard.text, 'a link copied since')
  t.is(clipboard.cleared, 0)
})

test('should clear them when Capy quits first, and count the minute from the last copy', async (t) => {
  const { clipboard, timers } = fakes()
  const clip = make(clipboard, timers)
  await clip.copy(WORDS)
  await clip.copy(WORDS)
  t.is(timers.due.size, 1, 'one timer, for the last copy')
  // main.js's quit has two passes, and shell.js clears at both: the first does it, the second
  // finds nothing left
  const [first, second] = await Promise.all([clip.clear(), clip.clear()])
  t.ok(first, 'the quit clears them')
  t.absent(second)
  t.is(clipboard.text, '')
  t.is(timers.due.size, 0)
  // A clipboard that can't be read keeps what it has: nothing is cleared blindly
  await clip.copy(WORDS)
  clipboard.readText = () => Promise.reject(new Error('no clipboard'))
  t.absent(await clip.clear())
  t.is(clipboard.cleared, 1)
})

// Each write is a new clipboard (Chromium's ScopedClipboardWriter commits once per write), so
// the markers go in the words' own write, one ClipboardItem, and nothing follows it
test('should put the words there in one write, with the markers beside them', async (t) => {
  const concealed = raw('org.nspasteboard.ConcealedType')
  const transient = raw('org.nspasteboard.TransientType')
  const { clipboard, timers } = fakes()
  t.ok(await make(clipboard, timers, 'darwin').copy(WORDS))
  t.alike(clipboard.writes, ['write'], 'one write')
  t.is(clipboard.text, WORDS, 'the words')
  t.alike(clipboard.types.sort(), ['text/plain', concealed, transient].sort(), 'a Mac’s markers')
  t.is(clipboard.items[concealed], '', 'markers carry nothing')
  t.is(clipboard.items[transient], '')

  const win = fakes()
  t.ok(await make(win.clipboard, win.timers, 'win32').copy(WORDS))
  t.alike(win.clipboard.writes, ['write'])
  const zero = '\u0000\u0000\u0000\u0000'
  t.is(win.clipboard.items[raw('CanIncludeInClipboardHistory')], zero, 'out of Win+V’s history')
  t.is(win.clipboard.items[raw('CanUploadToCloudClipboard')], zero, 'out of the cloud clipboard')
  t.is(win.clipboard.text, WORDS)

  const linux = fakes()
  t.ok(await make(linux.clipboard, linux.timers, 'linux').copy(WORDS))
  t.is(linux.clipboard.items[raw('x-kde-passwordManagerHint')], 'secret', 'Klipper skips it')
  t.is(linux.clipboard.text, WORDS)
  t.alike(Object.keys(MARKERS).sort(), ['darwin', 'linux', 'win32'])
})

test('should still copy the words alone where the markers can’t go', async (t) => {
  // A system with none, a clipboard with no write(), or a write() that refuses them: the words
  // go by writeText, still one write
  const other = fakes()
  t.ok(await make(other.clipboard, other.timers, 'freebsd').copy(WORDS))
  t.alike(other.clipboard.writes, ['writeText'])
  t.is(other.clipboard.text, WORDS)

  const old = fakes()
  delete old.clipboard.write
  t.ok(await make(old.clipboard, old.timers).copy(WORDS))
  t.alike(old.clipboard.writes, ['writeText'])

  const none = fakes()
  t.ok(await createWordsClip({ clipboard: none.clipboard, timers: none.timers }).copy(WORDS))
  t.alike(none.clipboard.writes, ['writeText'], 'no ClipboardItem given')

  const refusing = fakes()
  refusing.clipboard.write = () => Promise.reject(new Error('raw formats refused'))
  t.ok(await make(refusing.clipboard, refusing.timers).copy(WORDS))
  t.is(refusing.clipboard.text, WORDS)
  t.alike(refusing.clipboard.types, ['text/plain'])
})

test('should copy nothing that isn’t the 24 words', async (t) => {
  const { clipboard, timers } = fakes()
  const clip = make(clipboard, timers)
  for (const text of [
    '',
    'one two three',
    WORDS + ' extra',
    WORDS.toUpperCase(),
    WORDS.replace(' ', '\n'),
    42,
    null
  ]) {
    t.absent(await clip.copy(text))
  }
  t.is(clipboard.text, '', 'nothing written')
  t.alike(clipboard.writes, [])
  t.is(timers.due.size, 0)
})
