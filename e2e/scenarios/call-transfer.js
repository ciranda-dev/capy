// Does a file moving between the same people hurt their call? Ana, Bruno and Cris are in a call,
// cameras on. Each window keeps what its worker measures of each link in the call (quality.js: the
// audio's and the camera's loss, the jitter, the round trip, the verdict): for 20 s before; while
// Ana's big file (CAPY_E2E_TRANSFER_MB, 300 MB by default, made in the work dir and removed after)
// goes to Bruno; 20 s between; while a file of the same size in the room's Files goes to him too;
// and 20 s after. Bruno times both downloads. Each says it in a TRANSFER line, and checks that no
// link of the call read poor while a file moved and that the voice lost under 2% (the line between
// good and so-so). Cris is in the call and moves nothing. On one computer the files go over
// loopback, with no uplink to share: a call on a slow link needs this run between two computers on
// it
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const kit = require('../lib/kit')
const pair = require('../lib/pair')
const { ask } = require('../lib/flows')

const ROOM = (h) => `Transfer ${h.tag}`
const NAMES = { a: 'Ana', b: 'Bruno', c: 'Cris' }
const SIZE = Number(process.env.CAPY_E2E_TRANSFER_MB || 300) * 1e6
const QUIET = 20000 // ms measured before and after
const CARD = '#pane-chat .big-file'

module.exports = {
  order: 129,
  plan: [['a', 'b', 'c']],
  timeout: 900000,
  speech: { a: 'ana', b: 'bruno', c: 'ana' },
  after(ctx) {
    fs.rmSync(path.join(ctx.work, 'transfer'), { recursive: true, force: true })
    for (const person of ['a', 'b', 'c']) {
      fs.rmSync(path.join(ctx.work, person, 'saved'), { recursive: true, force: true })
    }
  },
  roles: {
    a: (h) => person(h, 'a'),
    b: (h) => person(h, 'b'),
    c: (h) => person(h, 'c')
  }
}

async function person(h, me) {
  const call = require('../lib/calls')(h)
  await h.signUp(`${NAMES[me]} ${h.tag}`, { look: { a: 0, b: 1, c: 3 }[me] })
  await h.js(async () => {
    const settings = await import('./js/settings.js')
    settings.set('transcribe', false)
    settings.set('captions', false)
    return true
  })
  if (me === 'a') {
    await h.createRoom(ROOM(h))
    await h.shareInvite(ROOM(h))
    const id = await kit.roomIdOf(h, ROOM(h))
    await h.waitMessage(
      'members',
      (m) => m.roomId === id && m.members.length === 3,
      240000,
      'bruno and cris in the room'
    )
    await h.untilFile('joined-b', 240000)
    await h.untilFile('joined-c', 240000)
    await h.startCall({ video: true })
    h.signal('calling')
  } else {
    await h.joinRoom(await h.untilFile('invite'), ROOM(h))
    h.signal('joined-' + me)
    await h.untilFile('calling', 240000)
    await h.joinCall({ camera: true })
  }
  await call.untilTiles(3, 'all three on the stage', 120000)
  await keep(h)
  h.signal('in-' + me)
  for (const other of ['a', 'b', 'c']) await h.untilFile('in-' + other, 120000)

  const marks = { before: Date.now() }
  await h.sleep(QUIET)
  const speeds = {}
  // A big file: Ana sends it, Bruno downloads it; the phase is his download
  const dir = path.join(h.work, 'transfer')
  if (me === 'a') {
    fs.mkdirSync(path.join(dir, 'files'), { recursive: true })
    makeFile(path.join(dir, 'dataset.bin'), SIZE)
    makeFile(path.join(dir, 'files', 'archive.bin'), SIZE)
    await h.openRoom(ROOM(h))
    const sent = Date.now()
    await pair.drop(h, '#pane-chat .chat-main', [path.join(dir, 'dataset.bin')])
    await h.expect(
      () => document.querySelectorAll('.attach-tray__item').length === 1,
      'the big file waits in the tray'
    )
    await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
    await h.expect(
      () => !!document.querySelector('#pane-chat .bubble[data-id] .big-file'),
      'my big file is in the room',
      600000
    )
    h.log(`read in and sent: ${(SIZE / 1e6 / ((Date.now() - sent) / 1000)).toFixed(1)} MB/s`)
    h.signal('sent')
  } else if (me === 'b') {
    await h.untilFile('sent', 600000)
    await h.openRoom(ROOM(h))
    await h.expect(
      (sel) => document.querySelector(sel + ' .files__again')?.textContent === 'Download',
      'the big file shows with Download',
      { ms: 120000, args: [CARD] }
    )
    const started = Date.now()
    await clickButton(h, 'Download')
    await h.expect(
      (sel) => document.querySelector(sel + ' .files__again')?.textContent === 'Save',
      'it came whole',
      { ms: 800000, every: 500, args: [CARD] }
    )
    speeds.big = rate(started)
    h.log(`the big file: ${SIZE / 1e6} MB at ${speeds.big} MB/s`)
    h.signal('b-big', JSON.stringify([started, Date.now()]))
  }
  ;[marks.big, marks.between] = JSON.parse(await h.untilFile('b-big', 900000))
  await h.sleep(QUIET)

  // An ordinary room Files download of the same size, the same way
  const roomId = await kit.roomIdOf(h, ROOM(h))
  if (me === 'a') {
    await ask(
      h,
      'add-room-files',
      { roomId, paths: [path.join(dir, 'files')], ref: 'e2e' },
      'room-files-added',
      () => true,
      600000
    )
    h.signal('added')
  } else if (me === 'b') {
    await h.untilFile('added', 600000)
    const { tree } = await h.poll(
      async () => {
        const answer = await ask(h, 'get-room-files', { roomId }, 'room-files')
        return answer.tree.folders[0]?.files[0] ? answer : null
      },
      'the file in the room’s Files',
      120000,
      1000
    )
    const file = tree.folders[0].files[0]
    const started = Date.now()
    await ask(
      h,
      'download-room-file',
      { roomId, id: file.id },
      'file-transfers',
      (m) => m.transfers.some((one) => one.state === 'done'),
      800000
    )
    speeds.files = rate(started)
    h.log(`the room Files download: ${SIZE / 1e6} MB at ${speeds.files} MB/s`)
    h.signal('b-files', JSON.stringify([started, Date.now()]))
  }
  ;[marks.files, marks.after] = JSON.parse(await h.untilFile('b-files', 900000))
  await h.sleep(QUIET)
  marks.end = Date.now()
  const phases = await h.js(summary, marks)
  h.log('TRANSFER ' + JSON.stringify({ me, size: SIZE, speeds, phases }))
  for (const name of ['big', 'files']) {
    const phase = phases[name]
    h.check(
      phase.samples > 0 && !phase.levels.poor && (phase.lost?.med ?? 0) < 2,
      `while the ${name === 'big' ? 'big file' : 'Files download'} moved, the call held: ` +
        `${JSON.stringify(phase.levels)}, audio lost ${phase.lost?.med ?? 0}% (median)`
    )
  }
  h.signal('done-' + me)
  for (const other of ['a', 'b', 'c']) await h.untilFile('done-' + other, 300000)
  // back to the call from the dock (the two who moved the files are in the room), then out of it
  if (me !== 'c') await h.clickSelector('#call-dock .call-dock__back')
  await call.inCall(30000)
  await h.leaveCall()
}

function rate(started) {
  return Number((SIZE / 1e6 / ((Date.now() - started) / 1000)).toFixed(1))
}

// Every call message from now on, with what the worker measures of each link
function keep(h) {
  return h.js(async () => {
    const bus = await import('./js/bus.js')
    window.__q = []
    bus.on('call', (m) => {
      if (!(m.people || []).some((p) => p.me)) return
      const at = Date.now()
      for (const p of m.people) {
        if (p.me || !p.quality) continue
        const q = p.quality
        window.__q.push({
          at,
          key: p.key,
          level: q.level,
          rtt: q.rtt,
          lost: q.lost,
          jitter: q.jitter,
          video: q.video?.camera?.lost ?? null,
          dropped: q.video?.camera?.dropped ?? null
        })
      }
    })
    return true
  })
}

// In the page: each phase's medians and worst, over every link this window has in the call
function summary(marks) {
  const phases = {
    before: [marks.before, marks.big],
    big: [marks.big, marks.between],
    between: [marks.between, marks.files],
    files: [marks.files, marks.after],
    after: [marks.after, marks.end]
  }
  const stats = (values) => {
    const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
    if (list.length === 0) return null
    const at = (q) => list[Math.min(list.length - 1, Math.floor(q * list.length))]
    return { med: at(0.5), p90: at(0.9), max: list.at(-1) }
  }
  const out = {}
  for (const [name, [from, to]] of Object.entries(phases)) {
    const rows = window.__q.filter((row) => row.at >= from && row.at < to)
    const levels = {}
    for (const row of rows) levels[row.level] = (levels[row.level] || 0) + 1
    out[name] = {
      seconds: Math.round((to - from) / 1000),
      samples: rows.length,
      lost: stats(rows.map((row) => row.lost)),
      video: stats(rows.map((row) => row.video)),
      dropped: stats(rows.map((row) => row.dropped)),
      jitter: stats(rows.map((row) => row.jitter)),
      rtt: stats(rows.map((row) => row.rtt)),
      levels
    }
  }
  return out
}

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

// A file of `size` bytes that don't repeat, written in pieces
function makeFile(file, size) {
  const fd = fs.openSync(file, 'w')
  const piece = crypto.randomBytes(4 * 1024 * 1024)
  try {
    for (let at = 0; at < size; at += piece.byteLength) {
      const chunk = piece.subarray(0, Math.min(piece.byteLength, size - at))
      chunk.writeUInt32LE(at >>> 0, 0)
      fs.writeSync(fd, chunk)
    }
  } finally {
    fs.closeSync(fd)
  }
}
