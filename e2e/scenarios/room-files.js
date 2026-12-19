// A room's Files: ana adds a folder with a subfolder and two files (an upload the worker reads off
// disk, as the system's dialog would hand it the paths); bruno opens the Files panel from the
// header's More, sees the tree, downloads one file with its ring (the bytes he saves are ana's),
// then the whole folder, removes a file from his device (it stays in Files and comes again) and
// downloads it once more. Ana renames one file and removes the other from Files; bruno's panel
// follows. Both report how fast the bytes went and the workers' peak memory (RSS) while they did.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { execFileSync } = require('child_process')
const pair = require('../lib/pair')
const { ask } = require('../lib/flows')

const ROOM = (h) => `Files ${h.tag}`
const BIG = 160 * 1024 * 1024 // bytes of the subfolder's file: long enough to measure a rate
const PANEL = '#pane-chat .files-panel'

module.exports = {
  order: 31,
  plan: [['a', 'b']],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      const top = path.join(h.work, 'fixture', 'Design')
      fs.mkdirSync(path.join(top, 'Q4'), { recursive: true })
      fs.writeFileSync(path.join(top, 'brief.md'), '# The brief\n')
      fs.writeFileSync(path.join(top, 'Q4', 'flow.bin'), crypto.randomBytes(BIG))
      const roomId = await roomIdOf(h)
      await openPanel(h)
      const memory = watchMemory()
      await watchTexts(h, '.files-panel .frow--uploading .frow__meta-text')
      const started = Date.now()
      const added = await ask(
        h,
        'add-room-files',
        { roomId, paths: [top], ref: 'e2e' },
        'room-files-added'
      )
      const ms = Date.now() - started
      h.check(added.files === 2 && added.folders === 2, 'the folder went in: 2 folders, 2 files')
      checkLines(h, await h.js(() => window.seen), 'Adding · ', 'the upload')
      h.log(
        `upload: ${mb(BIG)} in ${ms} ms (${rate(BIG, ms)}), worker peak RSS ${mb(memory.stop())}`
      )
      await h.expect(() => {
        const names = [...document.querySelectorAll('.files-panel .frow__name')].map(
          (el) => el.textContent
        )
        return ['Design', 'Q4', 'brief.md', 'flow.bin'].every((name) => names.includes(name))
      }, 'ana sees the tree in her panel')
      await h.shot('a-panel')
      h.signal('a-added')

      await h.untilFile('b-done', 300000)
      const { tree } = await ask(h, 'get-room-files', { roomId }, 'room-files')
      const design = tree.folders[0]
      const brief = design.files.find((one) => one.name === 'brief.md')
      const flow = design.folders[0].files[0]
      await ask(
        h,
        'rename-room-file',
        { roomId, id: brief.id, name: 'Brief.md' },
        'room-files-changed'
      )
      await ask(h, 'delete-room-file', { roomId, id: flow.id }, 'room-files-changed')
      h.signal('a-changed')
      await h.untilFile('b-saw', 120000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.untilFile('a-added', 240000)
      const roomId = await roomIdOf(h)
      h.win.setContentSize(1440, 900)
      await h.focus() // a window in front paints, so the screenshots show what is on it now
      await openPanel(h)
      await h.expect(
        () => {
          const names = [...document.querySelectorAll('.files-panel .frow__name')].map(
            (el) => el.textContent
          )
          return ['Design', 'Q4', 'brief.md', 'flow.bin'].every((name) => names.includes(name))
        },
        'bruno sees the folder, its subfolder and both files',
        { ms: 60000 }
      )
      h.check(
        await h.js(
          () =>
            document.querySelector('.files-panel .frow--file[data-state]').dataset.state ===
            'available'
        ),
        'nothing downloaded by itself: the ring says it can come'
      )
      await h.shot('b-panel-available')

      // One file, with its ring
      const memory = watchMemory()
      await watchTexts(h, '.files-panel .frow--file[data-state="downloading"] .frow__meta-text')
      const started = Date.now()
      await h.js(() => {
        const row = [...document.querySelectorAll('.files-panel .frow--file')].find(
          (el) => el.querySelector('.frow__name').textContent === 'flow.bin'
        )
        row.querySelector('.fring').click()
      })
      await h.expect(
        () =>
          [...document.querySelectorAll('.files-panel .frow--file')].some(
            (el) =>
              el.querySelector('.frow__name').textContent === 'flow.bin' &&
              el.dataset.state === 'downloaded'
          ),
        'flow.bin downloaded: the ring says it is here',
        { ms: 180000 }
      )
      const ms = Date.now() - started
      const fast = checkLines(h, await h.js(() => window.seen), '', 'the download')
      h.check(fast > 0, 'and one of them has a speed, measured by the worker')
      h.log(
        `download: ${mb(BIG)} in ${ms} ms (${rate(BIG, ms)}), worker peak RSS ${mb(memory.stop())}`
      )
      await h.shot('b-panel-downloaded')
      const { tree } = await ask(h, 'get-room-files', { roomId }, 'room-files')
      const design = tree.folders[0]
      const flow = design.folders[0].files[0]
      const out = path.join(h.work, 'out-b')
      const saved = await ask(
        h,
        'save-room-file',
        { roomId, id: flow.id, dest: path.join(out, 'flow.bin'), ref: 's1' },
        'room-file-saved'
      )
      const original = fs.readFileSync(path.join(h.work, 'fixture', 'Design', 'Q4', 'flow.bin'))
      h.check(fs.readFileSync(saved.path).equals(original), 'the saved file is byte for byte ana’s')

      // The whole folder, then saved with its subfolder
      await ask(
        h,
        'download-room-file',
        { roomId, id: design.id },
        'file-transfers',
        (m) => m.transfers.filter((one) => one.state === 'done').length >= 2,
        120000
      )
      const folder = await ask(
        h,
        'save-room-file',
        { roomId, id: design.id, dest: out, ref: 's2' },
        'room-file-saved'
      )
      h.check(
        fs.readFileSync(path.join(folder.path, 'brief.md'), 'utf8') === '# The brief\n' &&
          fs.readFileSync(path.join(folder.path, 'Q4', 'flow.bin')).equals(original),
        'the folder saved with its subfolder, the bytes the same'
      )

      // Removed from this device: it stays in Files, and comes again
      await ask(h, 'remove-room-file-here', { roomId, id: flow.id }, 'room-file-removed')
      await ask(h, 'get-room-files', { roomId }, 'room-files')
      await h.expect(
        () =>
          [...document.querySelectorAll('.files-panel .frow--file')].some(
            (el) =>
              el.querySelector('.frow__name').textContent === 'flow.bin' &&
              el.dataset.state === 'available'
          ),
        'removed from this device: still in Files, the ring says it can come again'
      )
      await ask(
        h,
        'download-room-file',
        { roomId, id: flow.id },
        'file-transfers',
        (m) => m.transfers.some((one) => one.id === flow.id && one.state === 'done'),
        120000
      )
      h.check(true, 'and it came again')

      // 860 px: the panel keeps its width, the messages give way
      h.win.setContentSize(860, 900)
      await h.sleep(400)
      await h.shot('b-panel-860')
      h.win.setContentSize(1440, 900)
      await h.sleep(300)

      // The keyboard: one row in the Tab order, the arrows move it, left folds, right unfolds
      const designRow = `.files-panel .frow[data-id="${design.id}"]`
      await h.js((sel) => document.querySelector(sel).focus(), designRow)
      await h.key(designRow, 'ArrowLeft')
      await h.expect(
        (sel) =>
          document.querySelector(sel)?.closest('li').getAttribute('aria-expanded') === 'false',
        'Left folds the folder in focus',
        { args: [designRow] }
      )
      await h.key(designRow, 'ArrowRight')
      await h.expect(
        (sel) =>
          document.querySelector(sel)?.closest('li').getAttribute('aria-expanded') === 'true',
        'Right unfolds it',
        { args: [designRow] }
      )
      await h.key(designRow, 'ArrowDown')
      await h.expect(
        () =>
          document.activeElement?.classList.contains('frow') &&
          document.activeElement.querySelector('.frow__name')?.textContent === 'Q4' &&
          document.activeElement.tabIndex === 0 &&
          document.querySelectorAll('.files-panel .frow[tabindex="0"]').length === 1,
        'Down goes to the next row, the one row in the Tab order'
      )

      // Two targets when Files is open: the chat's and Files', the one under the pointer lit
      const drag = (sel, type) =>
        h.js(
          (selector, kind) => {
            const dt = new window.DataTransfer()
            dt.items.add(new window.File(['x'], 'x.txt', { type: 'text/plain' }))
            const target = document.querySelector(selector)
            target.dispatchEvent(
              new window.DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: dt })
            )
          },
          sel,
          type
        )
      await drag('#pane-chat .chat-main .messages, #pane-chat .chat-main', 'dragover')
      await h.expect(() => {
        const chat = document.querySelector('#pane-chat .chat-main > .drop')
        const files = document.querySelector('.files-panel .files-drop')
        return (
          chat &&
          !chat.hidden &&
          chat.classList.contains('drop--on') &&
          files &&
          !files.hidden &&
          !files.classList.contains('files-drop--on')
        )
      }, 'dragging over the messages: both targets, the chat lit')
      h.log(
        'chat drop target: ' +
          JSON.stringify(
            await h.js(() => {
              const chat = document.querySelector('#pane-chat .chat-main > .drop')
              const box = chat.getBoundingClientRect()
              const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
              return {
                box: [box.x, box.y, box.width, box.height].map(Math.round),
                display: window.getComputedStyle(chat).display,
                top: at?.className
              }
            })
          )
      )
      await h.sleep(300)
      await h.shot('b-drop-chat')
      await drag('.files-panel .ftree', 'dragover')
      await h.expect(
        () =>
          document.querySelector('.files-panel .files-drop').classList.contains('files-drop--on') &&
          !document.querySelector('#pane-chat .chat-main > .drop').classList.contains('drop--on'),
        'over the panel: Files lit'
      )
      await h.sleep(300)
      await h.shot('b-drop-files')
      await h.js(() => document.dispatchEvent(new window.DragEvent('dragend', { bubbles: true })))
      await h.expect(
        () => document.querySelector('.files-panel .files-drop').hidden,
        'the targets go when the drag ends'
      )

      // The page: folders and a table, rows ticked, the selection bar
      await h.clickSelector('.files-panel__head button[aria-label="Open as a page"]')
      await h.expect(() => {
        const page = document.querySelector('#pane-chat .files-page')
        return page && !page.hidden && page.getBoundingClientRect().width > 600
      }, 'Open as a page: the page in place of the messages')
      await h.clickSelector(`.files-page .folders .frow[data-id="${design.id}"]`)
      await h.expect(
        () => document.querySelectorAll('.files-page .ftable tbody tr').length === 2,
        'the folder’s folder and file in the table'
      )
      await h.js(() => {
        for (const tr of document.querySelectorAll('.files-page .ftable tbody tr')) tr.click()
      })
      await h.expect(() => {
        const bar = document.querySelector('.files-page .selbar')
        return bar && !bar.hidden && /2/.test(bar.querySelector('.selbar__n').textContent)
      }, 'two ticked: the selection bar says so')
      await h.sleep(300)
      await h.shot('b-page')
      await h.click('Back to the room', { within: '.files-page' })
      await h.expect(
        () =>
          document.querySelector('#pane-chat .files-page').hidden &&
          !document.querySelector('#pane-chat .files-panel').hidden,
        'back to the room, the panel open'
      )
      h.signal('b-done')

      await h.untilFile('a-changed', 120000)
      await h.expect(
        () => {
          const names = [...document.querySelectorAll('.files-panel .frow__name')].map(
            (el) => el.textContent
          )
          return (
            names.includes('Brief.md') && !names.includes('brief.md') && !names.includes('flow.bin')
          )
        },
        'bruno sees the rename and the file removed from Files',
        { ms: 60000 }
      )
      await h.shot('b-panel-after')

      // The panel in the other languages' words: Portuguese in the light theme, Arabic right
      // to left (the settings the language switch writes, then the window loads again)
      for (const [language, theme, label] of [
        ['pt-BR', 'light', 'Arquivos'],
        ['ar', 'dark', 'الملفات']
      ]) {
        await h.js(
          (lang, look) => {
            const settings = JSON.parse(localStorage.getItem('capy:settings') || '{}')
            localStorage.setItem(
              'capy:settings',
              JSON.stringify({ ...settings, language: lang, languageAuto: false, theme: look })
            )
            location.reload()
          },
          language,
          theme
        )
        await h.sleep(1500)
        await h.booted()
        await h.until(
          () => !!document.querySelector('#pane-chat .chat-header__actions'),
          'the room'
        )
        await h.sleep(800)
        await h.header(label) // the header's Room menu
        await h.expect(
          () => !document.querySelector('#pane-chat .files-panel').hidden,
          `the Files panel in ${language}`
        )
        await h.sleep(800)
        await h.shot('b-panel-' + language + '-' + theme)
      }
      h.signal('b-saw')
    }
  }
}

// In the page: window.seen collects every text the matching elements say (a transfer's line as it
// changes), for a check of the progress a person could read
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

// The lines of a transfer: bytes of the total, then only what was measured
function checkLines(h, lines, lead, what) {
  const shape = new RegExp(
    `^${lead}[\\d.]+ (B|KB|MB|GB) of [\\d.]+ (B|KB|MB|GB)( · [\\d.]+ (B|KB|MB)/s)?( · about [\\d hmins]+ left)?( · from \\d+ (device|devices))?$`
  )
  const mine = lines.filter((text) => text.startsWith(lead))
  h.check(mine.length > 0, `${what}: ${mine.length} lines with bytes of the total`)
  h.check(
    mine.every((text) => shape.test(text)),
    `${what}: each says only bytes, total and what was measured (${mine.at(-1)})`
  )
  const fast = mine.filter((text) => /\/s/.test(text))
  h.log(`${what}: ${fast.length} lines with a speed${fast.length ? ', e.g. ' + fast.at(-1) : ''}`)
  return fast.length
}

// The open room's id, from what the worker said of the rooms
async function roomIdOf(h) {
  const name = ROOM(h)
  const rooms = await h.poll(
    () =>
      [...h.worker.messages]
        .reverse()
        .find((m) => m.type === 'rooms' && m.rooms.some((r) => r.name === name)),
    'the room in the list'
  )
  return rooms.rooms.find((r) => r.name === name).id
}

// Files, from the header's Room menu
async function openPanel(h) {
  await h.header('Files')
  await h.expect(
    (sel) => {
      const panel = document.querySelector(sel)
      return panel && !panel.hidden && panel.getBoundingClientRect().width > 300
    },
    'the Files panel open, on screen',
    { args: [PANEL] }
  )
}

// The peak RSS of Capy's Bare workers while it runs, sampled with ps
function watchMemory() {
  let peak = 0
  const sample = () => {
    try {
      const out = execFileSync('ps', ['-A', '-o', 'rss=,command='], { encoding: 'utf8' })
      for (const line of out.split('\n')) {
        if (!line.includes('workers/main.js')) continue
        peak = Math.max(peak, Number(line.trim().split(/\s+/)[0]) * 1024)
      }
    } catch {}
  }
  sample()
  const timer = setInterval(sample, 200)
  return {
    stop() {
      clearInterval(timer)
      sample()
      return peak
    }
  }
}

function mb(bytes) {
  return (bytes / 1024 / 1024).toFixed(1) + ' MB'
}

function rate(bytes, ms) {
  return (bytes / 1024 / 1024 / (ms / 1000)).toFixed(1) + ' MB/s'
}
