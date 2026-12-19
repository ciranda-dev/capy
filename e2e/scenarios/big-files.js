// Big files, end to end between two apps on this computer (a direct connection): ana drops a ~300
// MB file (made under the OS's temp dir, removed after) and it goes in a message of its own, with
// its send's progress; bruno sees its card with its size and Download (nothing comes by itself),
// downloads it, pauses (the bar stops), resumes (it goes on from where it was), and saves it where
// the save dialog says: the saved file is ana's, byte for byte (SHA-256). Both measure the worker's
// peak memory (RSS) while the file moves, and how fast it went. A local blind peer runs
// (scripts/blind-peer.js), and then ana drops a ~30 MB file: over the 10 MB the team's machines
// carry, so it's a big file too (bruno sees its card and Download), and the blind peer is never
// given it (`get-blind-peers`: what this device handed it grows by far less than the file, while it
// holds all of the room)
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { execFileSync } = require('child_process')
const { dialog } = require('electron')
const pair = require('../lib/pair')
const kit = require('../lib/kit')
const { pids } = require('../lib/worker')

const ROOM = (h) => `Big files ${h.tag}`
// CAPY_E2E_BIG_MB makes it another size (a bigger one shows whether the memory stays flat)
const SIZE = Number(process.env.CAPY_E2E_BIG_MB || 300) * 1024 * 1024
const NAME = 'dataset.bin'
const CARD = '#pane-chat .big-file'
const THIRTY = 'thirty-mb.bin' // over 10 MB, a big file
const THIRTY_SIZE = 30e6

module.exports = {
  order: 31,
  plan: [['a', 'b']],
  timeout: 600000,
  speech: false,
  async before(ctx) {
    const peer = ctx.spawn('blind-peer', process.execPath, [
      'scripts/blind-peer.js',
      path.join(ctx.work, 'blind-peer')
    ])
    const [, key] = await ctx.line(peer, /Listening at (\S+)/, 60000)
    ctx.flags.push('--blind-peer-key', key)
    ctx.log('blind peer listening; the apps get --blind-peer-key')
  },
  // The big files' stores hold a copy each: the work dir keeps the logs, not those
  after(ctx) {
    for (const person of ['a', 'b']) {
      for (const dir of findDirs(path.join(ctx.work, person), 'big-files')) {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  },
  roles: {
    async a(h) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-big-'))
      const file = path.join(dir, NAME)
      try {
        const hash = makeFile(file, SIZE)
        h.log(`made ${NAME}: ${SIZE} bytes, sha256 ${hash.slice(0, 16)}…`)
        await pair.host(h, ROOM(h))
        await h.focus()
        const memory = watchMemory()
        await watchTexts(h, '#pane-chat .files-pending .mono')
        const started = Date.now()
        await pair.drop(h, '#pane-chat .chat-main', [file])
        await h.expect(
          () => document.querySelectorAll('.attach-tray__item').length === 1,
          'the big file waits in the tray'
        )
        await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
        await h.expect(
          () =>
            [...document.querySelectorAll('#pane-chat .files-pending .mono')].some((el) =>
              /^\d+%( · .+)?$/.test(el.textContent)
            ) || !!document.querySelector('#pane-chat .bubble[data-id] .big-file'),
          'its send shows its progress',
          60000
        )
        await h.expect(
          () => !!document.querySelector('#pane-chat .bubble[data-id] .big-file'),
          'my big file is in the room',
          300000
        )
        const sent = (await h.js(() => window.seen)).filter((text) => /^\d+% · /.test(text))
        h.check(
          sent.length > 0 &&
            sent.every((text) =>
              /^\d+% · [\d.]+ (B|KB|MB|GB) of [\d.]+ (MB|GB)( · [\d.]+ (KB|MB)\/s)?( · about [\d hmins]+ left)?$/.test(
                text
              )
            ),
          `its send says bytes of the total, and only what was measured (${sent.at(-1)})`
        )
        h.log(`send lines with a speed: ${sent.filter((text) => /\/s/.test(text)).length}`)
        const seconds = (Date.now() - started) / 1000
        h.log(`read in and sent: ${(SIZE / 1024 / 1024 / seconds).toFixed(1)} MB/s`)
        await h.expect(
          (sel) => document.querySelector(sel + ' .files__again')?.textContent === 'Save',
          'its card offers Save to me, who has it whole',
          { args: [CARD] }
        )
        h.signal('sent', hash)
        await h.untilFile('b-done', 540000)
        h.log(`ana's worker RSS: ${memory.stop()} (a ${SIZE / 1024 / 1024} MB file)`)

        // ~30 MB is over the 10 MB the team's machines carry, so a big file too, and the blind peer
        // is never given it
        const thirty = path.join(dir, THIRTY)
        makeFile(thirty, THIRTY_SIZE)
        const before = await synced(h, 'the blind peer holds the room before the 30 MB file')
        await pair.drop(h, '#pane-chat .chat-main', [thirty])
        await h.expect(
          () => document.querySelectorAll('.attach-tray__item').length === 1,
          'the 30 MB file waits in the tray'
        )
        await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
        await h.expect(
          (name) =>
            [...document.querySelectorAll('#pane-chat .bubble[data-id] .big-file')].some(
              (card) => card.querySelector('.file-card__name')?.textContent === name
            ),
          'the 30 MB file is in the room as a big file',
          { ms: 120000, args: [THIRTY] }
        )
        h.signal('thirty')
        await h.sleep(5000) // what a send hands the blind peer goes at once
        const after = await synced(h, 'the blind peer holds the room after it')
        h.check(
          after.bytes - before.bytes < THIRTY_SIZE / 10,
          `the blind peer was never given the 30 MB file (${after.bytes - before.bytes} bytes more)`
        )
        await h.untilFile('b-thirty', 180000)
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.focus()
      const hash = await h.untilFile('sent', 540000)
      await h.expect(
        (sel, name, size) => {
          const card = document.querySelector(sel)
          return (
            card?.querySelector('.file-card__name')?.textContent === name &&
            card.querySelector('.file-card__meta')?.textContent.endsWith(' · ' + size) &&
            card.querySelector('.files__again')?.textContent === 'Download'
          )
        },
        'the big file shows with its size and Download',
        { ms: 120000, args: [CARD, NAME, sizeOf(SIZE)] }
      )
      await h.sleep(2000)
      h.check(
        (await h.js((sel) => document.querySelector(sel + ' .files__again').textContent, CARD)) ===
          'Download',
        'nothing comes by itself: still Download'
      )

      const memory = watchMemory()
      await watchTexts(h, CARD + ' .big-file__note')
      const started = Date.now()
      await clickButton(h, 'Download')
      await h.expect(
        (sel) => {
          const match = / (\d+)%$/.exec(
            document.querySelector(sel + ' .file-card__meta')?.textContent
          )
          return match && Number(match[1]) >= 5
        },
        'it downloads, with its progress',
        { ms: 120000, args: [CARD] }
      )
      const downloading = await h.expect(
        (sel) => {
          const note = document.querySelector(sel + ' .big-file__note')?.textContent || ''
          const bar = document.querySelector(sel + ' .big-file__bar')
          return /^[\d.]+ (KB|MB)\/s/.test(note) &&
            /of [\d.]+ MB/.test(bar.getAttribute('aria-valuetext'))
            ? { note, valuetext: bar.getAttribute('aria-valuetext') }
            : null
        },
        'its card says the speed, and the bar the bytes of the total',
        { ms: 120000, every: 100, args: [CARD] }
      )
      h.log(`while it downloads: ${downloading.note} | ${downloading.valuetext}`)
      await clickButton(h, 'Pause')
      await h.expect(
        (sel) =>
          [...document.querySelectorAll(sel + ' .files__again')].some(
            (el) => el.textContent === 'Resume'
          ),
        'paused: it offers Resume',
        { args: [CARD] }
      )
      const paused = await percentOf(h)
      await h.sleep(2000)
      const still = await percentOf(h)
      h.check(still === paused, `paused, the bar stays at ${paused}%`)
      h.check(paused > 0 && paused < 100, `it paused part way (${paused}%)`)
      const resumed = Date.now()
      await clickButton(h, 'Resume')
      await h.expect(
        (sel) => document.querySelector(sel + ' .files__again')?.textContent === 'Save',
        'it resumed and came whole',
        { ms: 300000, args: [CARD] }
      )
      const lines = await h.js(() => window.seen)
      h.check(
        lines.every((text) =>
          /^([\d.]+ (KB|MB)\/s)?( · )?(about [\d hmins]+ left)?( · )?(from \d+ (person|people|device|devices))?$|^Paused$|^Saving…$|^Saved$|^Arrives only|^Waiting for/.test(
            text
          )
        ),
        `its card says only what was measured (${lines.length} lines, e.g. ${lines.at(-3)})`
      )
      const seconds = (Date.now() - started) / 1000
      const rest = ((SIZE / 1024 / 1024) * (100 - paused)) / 100
      h.log(
        `downloaded: ${(SIZE / 1024 / 1024 / seconds).toFixed(1)} MB/s with the pause, ` +
          `${(rest / ((Date.now() - resumed) / 1000)).toFixed(1)} MB/s after Resume`
      )

      // Save: the system's dialog says where (the harness answers for it), the worker writes it
      const saved = path.join(h.work, 'saved-b', NAME)
      fs.mkdirSync(path.dirname(saved), { recursive: true })
      const show = dialog.showSaveDialog
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: saved })
      try {
        const savedAt = Date.now()
        await clickButton(h, 'Save')
        await h.expect(
          (sel) => document.querySelector(sel + ' .big-file__note')?.textContent === 'Saved',
          'it says it saved it',
          { ms: 300000, args: [CARD] }
        )
        h.log(`saved: ${(SIZE / 1024 / 1024 / ((Date.now() - savedAt) / 1000)).toFixed(1)} MB/s`)
      } finally {
        dialog.showSaveDialog = show
      }
      h.check(fs.statSync(saved).size === SIZE, 'the saved file has all its bytes')
      h.check((await sha256Of(saved)) === hash, "the saved file is ana's, byte for byte (sha256)")
      h.log(`bruno's worker RSS: ${memory.stop()} (a ${SIZE / 1024 / 1024} MB file)`)
      fs.rmSync(path.dirname(saved), { recursive: true, force: true })
      h.signal('b-done')

      // ana's ~30 MB file is a big file here too: its card, its size and Download
      await h.untilFile('thirty', 180000)
      await h.expect(
        (name, size) =>
          [...document.querySelectorAll('#pane-chat .big-file')].some(
            (card) =>
              card.querySelector('.file-card__name')?.textContent === name &&
              card.querySelector('.file-card__meta')?.textContent.endsWith(' · ' + size) &&
              card.querySelector('.files__again')?.textContent === 'Download'
          ),
        'the 30 MB file shows as a big file, with its size and Download',
        { ms: 120000, args: [THIRTY, sizeOf(THIRTY_SIZE)] }
      )
      h.signal('b-thirty')
    }
  }
}

// The blind peer is connected and holds every byte this device handed it: what it says
async function synced(h, what) {
  const peer = await h.poll(
    async () => {
      const answer = await kit.ask(h, { type: 'get-blind-peers' }, 'blind-peers')
      const peer = answer.peers[0]
      return peer?.connected && peer.bytes > 0 && peer.mirrored === peer.bytes && peer
    },
    what,
    180000,
    1000
  )
  h.check(true, `${what} (${peer.mirrored} of ${peer.bytes} bytes)`)
  return peer
}

// The card's button with this label, clicked
async function clickButton(h, label) {
  await h.until(
    (sel, text) => {
      const button = [...document.querySelectorAll(sel + ' .files__again')].find(
        (el) => el.textContent === text && !el.disabled
      )
      if (!button) return false
      button.click()
      return true
    },
    `${label} on the big file's card`,
    { args: [CARD, label] }
  )
}

// The percent the card's meta says, or -1
async function percentOf(h) {
  return await h.js((sel) => {
    const match = / (\d+)%$/.exec(document.querySelector(sel + ' .file-card__meta')?.textContent)
    return match ? Number(match[1]) : -1
  }, CARD)
}

// In the page: window.seen collects every text the matching elements say, as it changes
function watchTexts(h, selector) {
  return h.js((sel) => {
    window.seen = []
    const look = () => {
      for (const el of document.querySelectorAll(sel)) {
        const text = el.textContent
        if (text && window.seen.at(-1) !== text) window.seen.push(text)
      }
    }
    new MutationObserver(look).observe(document.getElementById('pane-chat'), {
      subtree: true,
      childList: true,
      characterData: true
    })
    look()
  }, selector)
}

// A file of `size` random-looking bytes, written in pieces; returns its SHA-256
function makeFile(file, size) {
  const hash = crypto.createHash('sha256')
  const fd = fs.openSync(file, 'w')
  const piece = crypto.randomBytes(4 * 1024 * 1024)
  try {
    for (let at = 0; at < size; at += piece.byteLength) {
      const chunk = piece.subarray(0, Math.min(piece.byteLength, size - at))
      chunk[0] = at & 0xff // no two pieces the same
      chunk[1] = (at >> 8) & 0xff
      chunk[2] = (at >> 16) & 0xff
      chunk[3] = (at >> 24) & 0xff
      hash.update(chunk)
      fs.writeSync(fd, chunk)
    }
  } finally {
    fs.closeSync(fd)
  }
  return hash.digest('hex')
}

// As the card says it (renderer/js/views/chat/files.js sizeOf)
// As the app says a size: decimal units (1 MB = 1,000,000 bytes)
function sizeOf(bytes) {
  const mb = bytes / 1e6
  if (mb < 1000) return (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + ' MB'
  const gb = mb / 1000
  return (gb < 10 ? gb.toFixed(1) : Math.round(gb)) + ' GB'
}

async function sha256Of(file) {
  const hash = crypto.createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

// This app's worker's resident memory, sampled every half second: stop() says what it was when
// this started and its peak since, in MB
function watchMemory() {
  let peak = 0
  let first = 0
  const sample = () => {
    for (const pid of pids()) {
      try {
        const rss = Number(
          execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' })
        )
        peak = Math.max(peak, rss)
        first ||= rss
      } catch {} // it quit
    }
  }
  sample()
  const timer = setInterval(sample, 500)
  return {
    stop() {
      clearInterval(timer)
      sample()
      return `${Math.round(first / 1024)} MB before, ${Math.round(peak / 1024)} MB at its peak`
    }
  }
}

// The directories named `name` under `dir`
function findDirs(dir, name, found = []) {
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return found
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const full = path.join(dir, entry.name)
    if (entry.name === name) found.push(full)
    else findDirs(full, name, found)
  }
  return found
}
