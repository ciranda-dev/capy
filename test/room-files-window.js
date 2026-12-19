const test = require('brittle')

// A room's Files in the window: the same-name question before an upload, the line that says what a
// removal freed on this computer or that a file was already here, the moves a drag may make, and
// the audit's texts for a waiting download and its sources. Node only, on the fake DOM, as
// test/renderer-fuzz.js boots the renderer
const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ROOM = 'f'.repeat(64)
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)

const tree = {
  count: 3,
  size: 30,
  folders: [
    {
      id: 'd1',
      name: 'Docs',
      by: ME,
      count: 2,
      size: 20,
      folders: [{ id: 'd2', name: 'Old', by: ME, count: 1, size: 10, folders: [], files: [] }],
      files: [{ id: 'x1', name: 'a.pdf', size: 10, by: BO, version: 'v', versions: 1 }]
    }
  ],
  files: [{ id: 'x2', name: 'report.pdf', size: 10, by: ME, version: 'v', versions: 2 }]
}

// What the window sent the worker for this room (its JSON messages; the legacy strings aside)
function parsed(sent) {
  const out = []
  for (const { data } of sent) {
    try {
      const one = JSON.parse(String(data))
      if (one.roomId === ROOM) out.push(one)
    } catch {}
  }
  return out
}

async function open(t) {
  // the app's own console lines (each frame's type) stay out of the test's output
  const quiet = { log: console.log, error: console.error }
  if (!process.env.LOUD) console.log = console.error = () => {}
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const app = await boot()
  t.teardown(() => {
    app.close()
    Object.assign(console, quiet)
  })
  const files = await app.load('js/views/chat/filesstate.js')
  files.mountFilesState()
  files.setRoom({ id: ROOM, members: new Map([[ME, { me: true, name: 'Ana' }]]) })
  app.frame({ type: 'room-files', roomId: ROOM, tree, kept: [], transfers: [], runs: false })
  await app.settle()
  return { app, files, sent: () => parsed(app.ipc.sent) }
}

test(
  'should ask before an upload with a name already there, and send the answer (16.4)',
  { skip: isBare },
  async (t) => {
    const { app, files, sent } = await open(t)
    globalThis.bridge.pathForFile = (file) => file.path
    files.addPaths('', [{ path: '/up/report.pdf' }])
    const check = sent().find((one) => one.type === 'check-room-files')
    t.alike(check.paths, ['/up/report.pdf'], 'it asks the worker first')
    t.absent(
      sent().some((one) => one.type === 'add-room-files'),
      'nothing goes in yet'
    )

    app.frame({
      type: 'room-files-check',
      roomId: ROOM,
      ref: check.ref,
      same: [{ id: 'x2', name: 'report.pdf', size: 10, mayReplace: true }]
    })
    await app.settle()
    const dialog = document.querySelector('.files-same')
    t.ok(dialog, 'the question is on screen')
    const buttons = [...dialog.querySelectorAll('button')].map((one) => one.textContent)
    t.alike(buttons, ['Cancel', 'Keep both', 'Replace it', 'Add as new version'])
    ;[...dialog.querySelectorAll('button')].find((one) => one.textContent === 'Keep both').click()
    await app.settle()
    const add = sent().find((one) => one.type === 'add-room-files')
    t.alike(
      { paths: add.paths, same: add.same, parent: add.parent },
      {
        paths: ['/up/report.pdf'],
        same: 'both',
        parent: ''
      }
    )

    // with nobody's file of that name, it goes in at once, as a new version would; and one this
    // person may not take out of Files offers no Replace
    files.addPaths('d1', [{ path: '/up/new.txt' }])
    const second = sent()
      .filter((one) => one.type === 'check-room-files')
      .at(-1)
    app.frame({ type: 'room-files-check', roomId: ROOM, ref: second.ref, same: [] })
    await app.settle()
    t.is(
      sent()
        .filter((one) => one.type === 'add-room-files')
        .at(-1).same,
      'version'
    )
    files.addPaths('d1', [{ path: '/up/a.pdf' }])
    const third = sent()
      .filter((one) => one.type === 'check-room-files')
      .at(-1)
    app.frame({
      type: 'room-files-check',
      roomId: ROOM,
      ref: third.ref,
      same: [{ id: 'x1', name: 'a.pdf', size: 10, mayReplace: false }]
    })
    await app.settle()
    const other = [...document.querySelectorAll('.files-same')].at(-1)
    t.absent(
      [...other.querySelectorAll('button')].some((one) => one.textContent.startsWith('Replace')),
      'no Replace for someone else’s file'
    )
    app.frame({ type: 'room-files-check', roomId: ROOM, ref: 'nobody-asked', same: [] })
    await app.settle()
    t.is(
      sent().filter((one) => one.type === 'add-room-files').length,
      2,
      'an answer nobody asked for'
    )
  }
)

test(
  'should say what a removal freed, measured, and a file already here (5a, 5d)',
  { skip: isBare },
  async (t) => {
    const { app, files } = await open(t)
    app.frame({ type: 'room-file-deleted', roomId: ROOM, id: 'x2', cleared: 1, bytes: 0 })
    await app.settle()
    t.is(files.noteOf(ROOM), null, 'nothing was here: nothing to free')
    app.frame({ type: 'room-file-deleted', roomId: ROOM, id: 'x2', cleared: 1, bytes: 2e9 })
    await app.settle()
    t.is(files.noteOf(ROOM).text, 'Freeing space on this computer…')
    app.frame({ type: 'disk-freed', freed: 2 * 1024 ** 3, complete: true, size: 100 })
    await app.settle()
    t.is(files.noteOf(ROOM).text, 'Removed from this computer · 2.0 GB freed', 'the disk’s number')
    app.frame({ type: 'room-file-removed', roomId: ROOM, id: 'x2', cleared: 1, bytes: 10 })
    app.frame({ type: 'disk-freed', freed: 0, complete: false, size: 100 })
    await app.settle()
    t.is(
      files.noteOf(ROOM).text,
      'Removed from this computer The rest is freed when the disk has more room.'
    )
    app.frame({ type: 'room-files-keep', roomId: ROOM, keep: 1, cleared: 1, bytes: 10 })
    app.frame({ type: 'disk-freed', failed: true, freed: 0, complete: false, size: null })
    await app.settle()
    t.is(
      files.noteOf(ROOM).text,
      'Removed from this computer Its space is freed at the next start.'
    )

    app.frame({
      type: 'room-files-added',
      roomId: ROOM,
      files: 0,
      folders: 0,
      identical: [{ name: 'copy.pdf', id: 'x2' }]
    })
    await app.settle()
    t.alike(files.noteOf(ROOM), { text: 'This exact file is already here', show: 'x2' })
    files.forgetFiles(ROOM)
    t.is(files.noteOf(ROOM), null, 'a room left forgets it')
  }
)

test('should move rows only where they can go (5b)', { skip: isBare }, async (t) => {
  const { app, files } = await open(t)
  const tree = files.readData(ROOM).tree // as the views read it: cleaned, each node with its kind
  const moving = await app.load('js/views/chat/filesactions.js')
  t.is(moving.parentOf(tree, 'x1'), 'd1')
  t.is(moving.parentOf(tree, 'd2'), 'd1')
  t.is(moving.parentOf(tree, 'd1'), '')
  t.is(moving.parentOf(tree, 'x2'), '')
  t.is(moving.parentOf(tree, 'nope'), null)
  t.ok(moving.canMoveTo(tree, ['x1'], ''), 'out of a folder, to the top')
  t.ok(moving.canMoveTo(tree, ['x2'], 'd2'), 'into a folder')
  t.absent(moving.canMoveTo(tree, ['x1'], 'd1'), 'not where it is already')
  t.absent(moving.canMoveTo(tree, ['d1'], 'd2'), 'never into a folder inside it')
  t.absent(moving.canMoveTo(tree, ['d1'], 'd1'), 'nor into itself')
  t.absent(moving.canMoveTo(tree, ['x2'], 'gone'), 'nor into a folder that isn’t there')
  t.absent(moving.canMoveTo(tree, [], ''), 'nothing to move')
  t.ok(moving.canMoveTo(tree, ['x1', 'x2'], 'd2'), 'several at once')
})

test(
  'should say why a download waits, and count devices (the audit’s D17, D79)',
  { skip: isBare },
  async (t) => {
    const { app } = await open(t)
    const files = await app.load('js/views/chat/filesrows.js')
    t.is(files.waitingText({ needsKey: true }, BO), 'Waiting for its key from a member')
    t.ok(files.waitingText({ relayed: true }, BO).startsWith('Waiting for a direct connection to'))
    t.is(files.waitingText({}, BO), 'No direct connection to anyone who has it')
    t.alike(files.devicesPart(1), ['from 1 device'])
    t.alike(files.devicesPart(3), ['from 3 devices'])
    t.alike(files.devicesPart(0), [])
    t.alike(files.devicesPart('2'), [])
    const [status] = files.statusOf(
      { id: 'x2' },
      'downloading',
      { bytes: 5, total: 10, speed: 2048, left: null, sources: 2 },
      BO
    )
    t.ok(status.endsWith('from 2 devices'), 'never “people”: one person may have two')
  }
)

// An event as the panel's listeners take it: the fake DOM runs an element's own listeners only
function event(type, target, extra = {}) {
  const happened = { prevented: false, data: {} }
  return {
    happened,
    type,
    target,
    key: extra.key,
    relatedTarget: null,
    dataTransfer: {
      effectAllowed: '',
      dropEffect: '',
      types: [],
      setData: (kind, value) => (happened.data[kind] = value),
      setDragImage: () => {}
    },
    preventDefault: () => (happened.prevented = true),
    stopPropagation: () => {}
  }
}

test(
  'should say where an upload goes, let go of the selection, and move a dragged row (5b, 5c)',
  { skip: isBare },
  async (t) => {
    const { app, sent } = await open(t)
    const panel = await app.load('js/views/chat/filespanel.js')
    panel.showFilesPanel({ id: ROOM, members: new Map([[ME, { me: true, name: 'Ana' }]]) })
    app.frame({ type: 'room-files', roomId: ROOM, tree, kept: [], transfers: [], runs: false })
    await app.settle()
    const element = document.querySelector('.files-panel')
    const dest = () => element.querySelector('.files-dest')
    const here = () => dest().querySelector('.is-here')?.textContent
    t.ok(dest().textContent.startsWith('Add to:'), 'where the next upload goes, said')
    t.is(here(), 'Files', 'the top, with nothing selected')
    const row = (id) => element.querySelector('.frow[data-id="' + id + '"]')
    // a click on a folder selects it (and closes it: a second one opens it again)
    const click = (id) => row(id).dispatchEvent(event('click', row(id)))
    click('d1')
    click('d1')
    await app.settle()
    t.is(here(), 'Docs', 'a folder selected: into it')
    // a click where there is no row lets go of it, and nothing moves (the same rows)
    const rows = element.querySelectorAll('.frow').length
    element.dispatchEvent(event('click', element))
    await app.settle()
    t.is(here(), 'Files', 'back to the top')
    t.is(element.querySelectorAll('.frow').length, rows)

    // a file out of its folder, onto the top's crumb
    const start = event('dragstart', row('x1'))
    element.dispatchEvent(start)
    t.ok(start.happened.data['application/x-capy-room-files'], 'the drag carries the row')
    t.ok(row('x1').classList.contains('is-dragged'))
    const top = dest().querySelector('[data-drop=""]')
    const onTop = event('dragover', top)
    element.dispatchEvent(onTop)
    t.ok(onTop.happened.prevented, 'the top takes it')
    t.ok(top.classList.contains('is-drop'), 'and lights')
    const onItsFolder = event('dragover', row('d1'))
    element.dispatchEvent(onItsFolder)
    t.absent(onItsFolder.happened.prevented, 'where it is already: no')
    t.absent(top.classList.contains('is-drop'), 'the light moves with the pointer')
    element.dispatchEvent(event('drop', top))
    element.dispatchEvent(event('dragend', row('x1')))
    await app.settle()
    const move = sent()
      .filter((one) => one.type === 'move-room-file')
      .at(-1)
    t.alike({ id: move.id, parent: move.parent }, { id: 'x1', parent: '' }, 'the signed move')

    // a folder never into a folder inside it; into another one, and on the empty space, the top
    element.dispatchEvent(event('dragstart', row('d1')))
    const inside = event('dragover', row('d2'))
    element.dispatchEvent(inside)
    t.absent(inside.happened.prevented, 'not into itself')
    element.dispatchEvent(event('dragend', row('d1')))
    element.dispatchEvent(event('dragstart', row('x2')))
    const space = event('dragover', element)
    element.dispatchEvent(space)
    t.absent(space.happened.prevented, 'already at the top: nowhere to go')
    element.dispatchEvent(event('drop', row('d2')))
    await app.settle()
    t.alike(
      sent()
        .filter((one) => one.type === 'move-room-file')
        .map((one) => [one.id, one.parent]),
      [
        ['x1', ''],
        ['x2', 'd2']
      ]
    )
    // Escape lets go of a selection first
    click('d1') // closed now, and selected
    await app.settle()
    t.is(here(), 'Docs')
    element.dispatchEvent(event('keydown', element, { key: 'Escape' }))
    await app.settle()
    t.is(here(), 'Files')
  }
)
