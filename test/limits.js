// the window holds every field to the limit the worker and every device's apply hold it to
// (capy-worker's workers/lib/limits.js, the one table), and says it before it happens: what is left
// near the limit, how much is over past it, nothing cut, nothing sent that would be refused. The
// worker's side of each row is capy-worker's test/limits.js.
const test = require('brittle')
const fs = require('fs')
const path = require('path')
const worker = require('capy-worker/lib/limits')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const RENDERER = path.join(__dirname, '..', 'renderer')
const read = (...parts) => fs.readFileSync(path.join(RENDERER, ...parts), 'utf8')
// An ES module with no imports, read and evaluated here as test/code.js does
const evaluate = (source, names) =>
  // eslint-disable-next-line no-new-func
  new Function(source.replace(/^export /gm, '') + `\nreturn { ${names.join(', ')} }`)()
const table = evaluate(read('js', 'limits.js'), [
  'TEXT',
  'COUNT',
  'BYTES',
  'lengthOf',
  'measure',
  'fits'
])

// Where each limit of what people type is held in the window: every TEXT entry the worker has is
// here, or below as one the window doesn't type, so a new one can't come without its field
const FIELDS = {
  nickname: ['views/settings/profile.js', 'views/onboarding/name.js'], // and the first run's name
  status: ['views/settings/profile.js'],
  roomName: ['views/chat/newroom.js', 'views/chat/rename.js'],
  message: ['views/chat/composer.js', 'views/chat/thread.js', 'views/call/messages.js'],
  pollQuestion: ['views/call/poll-composer.js'],
  pollOption: ['views/call/poll-composer.js'],
  roomPollQuestion: ['views/chat/roompoll.js'], // a room's poll
  roomPollOption: ['views/chat/roompoll.js'],
  meetingTitle: ['views/schedule/editor.js'],
  meetingDescription: ['views/schedule/editor.js'],
  agendaTitle: ['views/schedule/editor-agenda.js', 'views/call/agenda-cards.js'],
  agendaNotes: ['views/schedule/editor-agenda.js'],
  checkin: ['views/schedule/checkin-dialog.js'],
  taskTitle: ['views/chat/tasks.js', 'views/call/marks.js'],
  decision: ['views/chat/decisions.js', 'views/call/marks.js'],
  noteBlock: ['views/call/note-rows.js'],
  canvasText: ['views/call/canvas/editor.js'],
  canvasComment: ['views/call/canvas/comments.js'],
  canvasItem: ['views/call/canvas/style.js'],
  canvasProblem: ['views/call/canvas/editor.js'],
  boardName: ['views/call/canvas/library.js'],
  breakoutLine: ['views/call/breakout.js'],
  ask: ['views/chat/ask.js', 'views/call/ask.js'],
  filter: ['views/chat/decisions.js', 'views/chat/filespanel.js', 'views/chat/filespage.js'],
  feedback: ['views/feedback/report.js'],
  join: ['views/chat/newroom.js'],
  fileName: ['views/chat/filespanel.js', 'views/chat/filesdialogs.js'],
  reportNote: ['ui/report-abuse.js'] // a report's note
}
// What has a limit but is no field the window types in: written by the worker or the AI, picked
// from a list, copied from a profile, read from a file's name or the computer's
const NOT_TYPED = {
  contactName: 'a copy of a profile’s name, the account’s',
  taskOwner: 'picked from the room’s people, or the name the AI found as said',
  taskDue: 'picked in a date field, or the day the AI found as said',
  mention: 'an @name picked from the room’s people (COUNT.mentionsPerMessage in mentions.js)',
  sticker: 'picked from the pack',
  emoji: 'picked from the picker (COUNT.reactionsPerMessage in reactions.js)',
  deviceName: 'the computer’s name, cleaned and cut by the worker (devices.deviceName)',
  deckName: 'a PDF’s file name, from the disk',
  segment: 'the transcript, the AI worker’s',
  segmentLang: 'the transcript’s language, the AI worker’s',
  minutes: 'the minutes, the AI worker’s',
  model: 'the model’s name, the AI worker’s'
}

test('the window counts with the worker’s own numbers (16w)', (t) => {
  t.alike(table.TEXT, worker.TEXT, 'every text, its limit and how it is counted')
  t.alike(table.COUNT, worker.COUNT, 'every count')
  t.alike(table.BYTES, worker.BYTES, 'every size: a file’s and a video message’s too (1.0.15)')
  const corpus = [
    '',
    'abc',
    'a'.repeat(4096),
    'a'.repeat(4097),
    '😀'.repeat(30),
    'سارة '.repeat(40),
    'a\nb',
    'a\tb',
    ' ',
    '1\n2\n3\n4\n5\n6\n7\n8\n9',
    'a' + String.fromCharCode(0xd83d),
    String.fromCharCode(0xdc00) + 'b'
  ]
  let same = 0
  for (const text of corpus) {
    for (const [name, limit] of Object.entries(worker.TEXT)) {
      const a = JSON.stringify([
        worker.lengthOf(text, limit.count),
        worker.measure(text, limit),
        worker.fits(text, limit)
      ])
      const b = JSON.stringify([
        table.lengthOf(text, limit.count),
        table.measure(text, limit),
        table.fits(text, limit)
      ])
      if (a === b) same++
      else t.fail(`${name} differs on ${JSON.stringify(text)}`)
    }
  }
  t.is(same, corpus.length * Object.keys(worker.TEXT).length, 'and measures alike')
})

test('every limit of what people type has its field in the window (16w)', (t) => {
  for (const name of Object.keys(worker.TEXT)) {
    if (!(name in FIELDS) && !(name in NOT_TYPED)) {
      t.fail(`TEXT.${name} has no field in the window: hold it there and name it in FIELDS`)
    }
  }
  for (const [name, files] of Object.entries(FIELDS)) {
    t.ok(name in worker.TEXT, `${name} is one of the worker's`)
    for (const file of files) {
      t.ok(read('js', ...file.split('/')).includes('TEXT.' + name), `${file} holds TEXT.${name}`)
    }
  }
})

test('no field keeps a number of its own (16w)', (t) => {
  // (the first run's name holds TEXT.nickname; a PIN's six digits are its boxes')
  const OWN = []
  const found = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (entry.name.endsWith('.js') && !file.includes(path.join('js', 'i18n'))) {
        const relative = path.relative(path.join(RENDERER, 'js'), file).split(path.sep).join('/')
        if (OWN.includes(relative)) continue
        const code = fs.readFileSync(file, 'utf8')
        for (const match of code.matchAll(/maxlength:\s*'\d+'|maxLength\s*=\s*\d+/g)) {
          found.push(relative + ': ' + match[0])
        }
      }
    }
  }
  walk(path.join(RENDERER, 'js'))
  t.alike(found, [], 'every maxlength comes from limits.js')
})

test('the modules with no imports keep the table’s numbers (16w)', (t) => {
  const note = evaluate(read('js', 'views', 'call', 'note-model.js'), ['MAX_TEXT', 'MAX_BLOCKS'])
  t.is(note.MAX_TEXT, worker.TEXT.noteBlock.max, 'a line of the shared notes')
  t.is(note.MAX_BLOCKS, worker.COUNT.noteBlocks, 'and their lines')
  t.is(
    evaluate(read('js', 'invite.js'), ['MAX_TEXT']).MAX_TEXT,
    worker.TEXT.join.max,
    'what the Join field reads'
  )
  const { added } = evaluate(read('js', 'views', 'call', 'agenda-model.js'), ['added'])
  const items = (n) => Array.from({ length: n }, (_, i) => ({ id: 'i' + i, title: 'x' }))
  t.ok(added({ items: items(worker.COUNT.agendaItems - 1) }, { id: 'n', title: 'n' }))
  t.is(added({ items: items(worker.COUNT.agendaItems) }, { id: 'n', title: 'n' }), null)
  const model = read('js', 'views', 'call', 'canvas', 'model.js')
  t.ok(model.includes(`const MAX_TEXT = ${worker.TEXT.canvasText.max}`), 'a canvas element’s text')
  t.ok(model.includes(`item.text.length <= ${worker.TEXT.canvasItem.max}`), 'a checklist item')
  const photo = read('js', 'ui', 'photo.js')
  t.ok(photo.includes('export const MAX_PHOTO = 32 * 1024'), 'a photo')
  t.is(32 * 1024, worker.BYTES.photo)
})

test('a file’s and a video message’s size are the table’s, in the window too (1.0.15)', (t) => {
  t.is(worker.BYTES.file, 10e6, 'an ordinary file: 10 MB, over it a big one')
  t.is(worker.BYTES.clip, 10e6, 'a video message: 10 MB')
  t.is(worker.BYTES.bigFile, Number.MAX_SAFE_INTEGER, 'a big file: no cap of its own')
  const USES = {
    'views/chat/files.js': ['BYTES.file'],
    'views/chat/gifs.js': ['BYTES.file'],
    'views/chat/recorder-video.js': ['BYTES.clip'],
    'views/settings/privacy.js': ['BYTES.file']
  }
  for (const [file, names] of Object.entries(USES)) {
    const code = read('js', ...file.split('/'))
    for (const name of names) t.ok(code.includes(name), `${file} holds ${name}`)
    t.absent(/\b(25|10)e[69]\b/.test(code), `${file} keeps no size of its own`)
  }
  t.absent(
    /10 \* 1024 \* 1024 \* 1024/.test(read('js', 'views', 'chat', 'thread.js')),
    'a thread’s files have no cap of their own either'
  )
})

// ---- The window's side, on the fake DOM

async function booted(t) {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  return app
}

const type = (input, value) => {
  input.value = value
  input.dispatchEvent(new globalThis.Event('input'))
}

test(
  'a field says what is left near its limit and how much is over past it (16w)',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const { limitField, limitNote, limitWrap, limitLine, maxLengthOf } =
      await app.load('js/ui/limit.js')
    const { TEXT } = await app.load('js/limits.js')

    const input = document.createElement('input')
    const box = document.createElement('div')
    box.append(input)
    document.body.append(box)
    const held = limitField(input, TEXT.roomName)
    const note = held.note
    t.ok(note.classList.contains('limit-note'), 'its line, there before it says anything')
    t.is(note.parentNode, box, 'right after the field')
    t.is(input.getAttribute('aria-describedby'), note.id, 'which the field names')
    t.is(input.maxLength, maxLengthOf(TEXT.roomName), 'it takes a little past its limit, no more')
    t.is(note.textContent, '', 'nothing to say far from the limit')
    input.focus()
    type(input, 'a'.repeat(58))
    t.is(note.textContent, '6 left', 'near the end, what is left')
    type(input, 'a'.repeat(66))
    t.is(note.textContent, 'Too long: 2 over the limit', 'past it, by how much, in words')
    t.ok(note.classList.contains('is-over'))
    t.is(input.getAttribute('aria-invalid'), 'true')
    t.absent(held.ok(), 'and it doesn’t fit')
    t.is(input.value.length, 66, 'nothing cut')
    type(input, 'a'.repeat(10))
    t.ok(held.ok())
    t.is(input.getAttribute('aria-invalid'), null, 'fits again')
    t.is(limitLine('😀'.repeat(31), TEXT.roomName), '2 left', 'an emoji uses 2 of what is left')

    // a field of lines takes any length and says how much is over
    const area = document.createElement('textarea')
    area.setAttribute('maxlength', '10')
    document.body.append(area)
    const lines = limitField(area, TEXT.message)
    t.is(area.getAttribute('maxlength'), null, 'a textarea is never cut')
    area.focus()
    type(area, 'a'.repeat(5000))
    t.is(lines.note.textContent, 'Too long: 904 over the limit')

    // fields that share a line: the one over says so, else the one typed in says what is left
    const shared = limitNote(document.createElement('span'))
    const a = shared.watch(document.createElement('input'), TEXT.pollOption)
    const b = shared.watch(document.createElement('input'), TEXT.pollOption)
    b.focus()
    type(b, 'b'.repeat(57))
    t.is(shared.note.textContent, '3 left')
    type(a, 'a'.repeat(61))
    t.is(shared.note.textContent, 'Too long: 1 over the limit', 'the one over first')
    t.absent(shared.ok())
    t.ok(shared.ok(b), 'each on its own')
    shared.forget(a)
    t.ok(shared.ok(), 'a field that went away counts no more')

    // a field saved as it is typed takes no more than its limit, and a paste that wouldn't fit
    // doesn't go in
    const live = limitNote(document.createElement('span'))
    const line = live.watch(document.createElement('textarea'), TEXT.noteBlock, { hard: true })
    t.is(line.maxLength, TEXT.noteBlock.max)
    line.value = 'a'.repeat(495)
    line.selectionStart = line.selectionEnd = 495
    const paste = new globalThis.Event('paste', { cancelable: true })
    paste.clipboardData = { getData: () => 'b'.repeat(8) }
    line.dispatchEvent(paste)
    t.ok(paste.defaultPrevented, 'the paste doesn’t go in')
    t.is(line.value.length, 495, 'and nothing of it is cut in')
    t.is(live.note.textContent, 'Too long: 3 over the limit', 'the line says by how much')
    const fits = new globalThis.Event('paste', { cancelable: true })
    fits.clipboardData = { getData: () => 'b'.repeat(5) }
    line.dispatchEvent(fits)
    t.absent(fits.defaultPrevented, 'one that fits goes in')
    const drop = new globalThis.Event('drop', { cancelable: true })
    drop.dataTransfer = { getData: () => 'c'.repeat(9) }
    line.dispatchEvent(drop)
    t.ok(drop.defaultPrevented, 'and a drop, the same')
    type(line, 'a'.repeat(100))
    t.is(live.note.textContent, '', 'what is typed next says it again')

    // a field edited in place has its line float under it
    const { wrap, held: inPlace } = limitWrap(document.createElement('input'), TEXT.taskTitle)
    t.ok(wrap.classList.contains('limit-wrap'))
    t.is(wrap.childNodes.length, 2, 'the field and its line')
    t.ok(inPlace.ok())
  }
)

test(
  'the composer keeps a message too long and says by how much (16w)',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const ME = 'a'.repeat(64)
    const ROOM = 'e'.repeat(64)
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
    await app.settle(50)
    const sent = () =>
      app.ipc.sent
        .map(({ data }) => {
          try {
            return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
          } catch {
            return null
          }
        })
        .filter((message) => message?.type === 'add-message')
    const form = document.querySelector('form.composer:not(.composer--thread)')
    const input = form.querySelector('.composer__input')
    const line = document.querySelector('.composer-note .limit-note')
    t.ok(line, 'the line under the composer holds it, in the lock’s place')
    input.focus()
    type(input, 'x'.repeat(4097))
    t.is(line.textContent, 'Too long: 1 over the limit')
    form.dispatchEvent(new globalThis.Event('submit', { cancelable: true }))
    await app.settle(20)
    t.is(sent().length, 0, 'nothing goes')
    t.is(input.value.length, 4097, 'and nothing of it is cut')
    type(input, 'x'.repeat(4096))
    t.is(line.textContent, '0 left')
    form.dispatchEvent(new globalThis.Event('submit', { cancelable: true }))
    await app.settle(20)
    t.is(sent().length, 1, 'a message of 4096 goes')
    t.is(line.textContent, '', 'and the line is quiet again')

    // a sealed message longer than one, refused where it opened, says so
    app.frame({
      type: 'messages',
      roomId: ROOM,
      messages: [
        { id: '001760000000000-0a0b0c0d', text: '', from: ME, at: 1, sealed: true, refused: 'long' }
      ]
    })
    await app.settle(50)
    const bubble = document.querySelector('.bubble--gone')
    t.ok(
      bubble?.textContent.includes(
        'This message is longer than a message can be, so Capy didn’t take it in'
      ),
      'a refused message says Capy didn’t take it in'
    )
  }
)

test(
  'a video message says its time left to 10 MB and stops there; sizes read in TB too (1.0.15)',
  { skip: isBare },
  async (t) => {
    const app = await booted(t)
    const { timeLeft, STOP_AT } = await app.load('js/views/chat/recorder-video.js')
    const { sizeOf } = await app.load('js/views/chat/incoming.js')
    const { BYTES } = await app.load('js/limits.js')
    t.ok(
      STOP_AT < BYTES.clip && STOP_AT > BYTES.clip - 2e6,
      'it stops short of 10 MB, for the last piece'
    )
    const piece = { size: 133000 } // a second at the recorder's bitrates
    const took = (pieces, bytes, at) => ({
      pieces: Array(pieces).fill(piece),
      bytes,
      started: 0,
      at
    })
    t.is(timeLeft(took(0, 0, 0), 500), null, 'nothing measured yet: no time said')
    t.is(timeLeft(took(1, 133000, 1000), 1000), null, 'nor after one piece')
    // 133 kB a second: what is left of STOP_AT at that rate
    const left = Math.ceil((STOP_AT - 266000) / 133 / 1000)
    t.is(timeLeft(took(2, 266000, 2000), 2000), left, `${left} s at 133 kB a second`)
    t.is(timeLeft(took(2, 266000, 2000), 3000), left - 1, 'counting down between pieces')
    t.is(timeLeft(took(2, 20000, 2000), 2000), 118, 'a slow encoder: the 2 minutes come first')
    t.is(timeLeft(took(70, STOP_AT, 70000), 70000), 0, 'at the limit: nothing left')
    t.is(sizeOf(BYTES.file), '10 MB', 'as the window says it')
    t.is(sizeOf(1.5e12), '1.5 TB', 'a big file has no cap, so TB')
    t.is(sizeOf(20e12), '20 TB')
    t.is(sizeOf(2.5e9), '2.5 GB')
  }
)
