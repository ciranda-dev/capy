// Editing a message (renderer/js/views/chat/edit-rules.js): which messages their author is offered
// Edit on, what the edit bar says it edits, what Save does with the field, what an edit sends and
// how its draft is kept. The worker (capy-worker account.js toView `editable`, apply) decides
// again: these are only what the window offers
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

// The renderer's ES modules, copied where Node reads them as modules (as helpers/boot-app.js does)
// (Node's fs, os, path and url: never loaded in Bare, where these tests are skipped)
async function load(file) {
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const { pathToFileURL } = require('url')
  const from = path.join(__dirname, '..', 'renderer', 'js')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-edit-'))
  fs.cpSync(from, dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }')
  return { module: await import(pathToFileURL(path.join(dir, file)).href), dir }
}

function remove(dir) {
  require('fs').rmSync(dir, { recursive: true, force: true })
}

const ID = '001760000000000-0a0b0c0d'
const room = { id: 'e'.repeat(64), secure: null }
const mine = { id: ID, mine: true, sealed: true, editable: true, text: 'Ship it on Friday' }

test(
  'Edit is offered on your own message the worker says may be edited, and nothing else',
  { skip: isBare },
  async (t) => {
    const { module: rules, dir } = await load('views/chat/edit-rules.js')
    t.teardown(() => remove(dir))
    const { mayEdit, MAX_EDITS } = rules
    t.is(MAX_EDITS, 10, 'COUNT.editsPerMessage, as the worker counts')
    t.is(mayEdit(room, mine), 'yes')
    t.is(mayEdit({ ...room, secure: { capacity: 2 } }, mine), 'yes', 'a secure room edits too')
    t.is(mayEdit(room, { ...mine, files: [{ name: 'a.png' }] }), 'yes', 'a caption')
    t.is(mayEdit(room, { ...mine, thread: ID, reply: ID }), 'yes', 'a reply in a thread')
    t.is(
      mayEdit(room, { ...mine, mine: false }),
      null,
      'someone else’s: owners delete, never rewrite'
    )
    t.is(mayEdit(room, { ...mine, editable: undefined }), null, 'what the worker wouldn’t take')
    for (const [what, extra] of [
      ['a sticker on its own', { sticker: 'capy-wave' }],
      ['a voice message', { voice: true }],
      ['a video message', { clip: true }],
      ['a poll', { poll: { question: 'Lunch?', options: ['a', 'b'] } }],
      ['a deleted one', { deleted: true }],
      ['one whose key isn’t here', { locked: true }],
      ['one longer than a message', { refused: 'long' }],
      ['a line: someone left', { left: true }],
      ['a line: renamed', { renamed: 'New' }],
      ['a line: a picture', { pictured: 'set' }],
      ['a line: Ask to join', { asking: 'on' }],
      ['a meeting’s card', { meeting: { id: 'm' } }]
    ]) {
      t.is(mayEdit(room, { ...mine, ...extra }), null, what)
    }
    for (const [what, extra] of [
      ['removed from the room', { banned: true }],
      ['muted there', { chatMuted: true }],
      ['a room still coming over', { syncing: true }],
      ['a room that said no to this device', { refused: true }],
      ['a room waiting to let this device in', { waiting: true }]
    ]) {
      t.is(mayEdit({ ...room, ...extra }, mine), null, what)
    }
    const used = { ...mine, editable: undefined, edited: { at: 5, n: 10 } }
    t.is(mayEdit(room, used), 'max', 'its 10 edits used: the row stays, off')
    t.is(mayEdit(room, { ...used, sealed: undefined }), null, 'a message before 9.2 never was')
    t.is(mayEdit(room, { ...used, edited: { at: 5, n: 9 } }), null)
    t.is(mayEdit(null, mine), null)
    t.is(mayEdit(room, null), null)
  }
)

test('what the bar says, what Up arrow edits and what Save does', { skip: isBare }, async (t) => {
  const { module: rules, dir } = await load('views/chat/edit-rules.js')
  t.teardown(() => remove(dir))
  const { editKind, newestEditable, saveOf, isCaption } = rules
  t.is(editKind(mine), 'message')
  t.is(editKind(mine, { thread: true }), 'reply')
  t.is(editKind({ ...mine, files: [{}] }, { thread: true }), 'caption', 'a caption first')
  t.ok(isCaption({ files: [{}] }))
  t.absent(isCaption({ files: [] }))

  const list = [
    { ...mine, id: 'a' },
    { id: 'b', mine: false, text: 'theirs' },
    { ...mine, id: 'c', voice: true },
    { ...mine, id: 'd', deleted: true }
  ]
  t.is(newestEditable(room, list)?.id, 'a', 'the newest of yours that may be edited')
  t.is(newestEditable(room, list.slice(1)), null, 'none: nothing happens')
  t.is(newestEditable(room, null), null)

  t.is(saveOf(mine, 'Ship it on Monday'), 'save')
  t.is(saveOf(mine, 'Ship it on Friday'), 'unchanged', 'Enter with nothing changed writes nothing')
  t.is(saveOf(mine, ''), 'empty', 'a text message is deleted, not emptied')
  const photo = { ...mine, files: [{}], text: 'A caption' }
  t.is(saveOf(photo, ''), 'save', 'an empty caption takes it off; the files stay')
  t.is(saveOf(photo, 'A caption'), 'unchanged')
  t.is(saveOf({ ...photo, text: '' }, ''), 'unchanged')
})

test(
  'an edit keeps its people, its link’s card and nothing it can’t change',
  { skip: isBare },
  async (t) => {
    const { module: rules, dir } = await load('views/chat/edit-rules.js')
    t.teardown(() => remove(dir))
    const { mentionSeeds, keptPreview, editRequest } = rules
    const BO = 'b'.repeat(64)
    const said = { ...mine, text: 'Hi @Bo and @Cy', mentions: [{ key: BO, start: 3, end: 6 }] }
    t.alike(mentionSeeds(said), [{ key: BO, token: '@Bo' }])
    t.alike(
      mentionSeeds({ ...said, mentions: [{ key: BO, start: 0, end: 2 }] }),
      [],
      'not an @name'
    )
    t.alike(mentionSeeds({ ...said, mentions: [{ key: BO, start: 3, end: 99 }] }), [])
    t.alike(mentionSeeds({ ...said, mentions: 'x' }), [])

    const card = {
      url: 'https://example.com/a',
      host: 'example.com',
      title: 'A page',
      description: 'About it',
      siteName: 'Example',
      image: 'data:image/webp;base64,UklGRg=='
    }
    const linked = { ...mine, text: 'See https://example.com/a', preview: card }
    t.alike(
      keptPreview(linked, 'https://example.com/a'),
      {
        url: 'https://example.com/a',
        title: 'A page',
        description: 'About it',
        siteName: 'Example',
        image: 'UklGRg=='
      },
      'the same link keeps its card, in the shape a message carries it'
    )
    t.is(
      keptPreview(linked, 'https://example.com/b'),
      undefined,
      'another link: a new card or none'
    )
    t.is(keptPreview(linked, null), undefined, 'the link gone: the card goes with it')
    t.is(keptPreview(mine, 'https://example.com/a'), undefined, 'none to keep')
    t.absent(
      'image' in
        keptPreview(
          { ...linked, preview: { ...card, image: 'data:image/png;base64,AA==' } },
          card.url
        ),
      'only a WebP picture goes back (the worker takes no other)'
    )

    t.alike(editRequest(room, mine, 'New'), { roomId: room.id, messageId: ID, text: 'New' })
    t.alike(
      editRequest(room, { ...mine, reply: 'x', thread: 'y', also: true }, 'New', {
        mentions: [{ key: BO, start: 0, end: 3 }],
        preview: { url: 'u', title: '' }
      }),
      {
        roomId: room.id,
        messageId: ID,
        text: 'New',
        mentions: [{ key: BO, start: 0, end: 3 }],
        preview: { url: 'u', title: '' }
      },
      'never what it answers, its thread or its files'
    )
  }
)

test('an edit in progress is a draft of its own', { skip: isBare }, async (t) => {
  const { module: rules, dir } = await load('views/chat/edit-rules.js')
  t.teardown(() => remove(dir))
  const { editDraftOf, editDraftValue } = rules
  const value = editDraftValue({ ...mine, edited: { at: 1, n: 3 } }, 'Half typed')
  t.alike(editDraftOf(value), { id: ID, n: 3, text: 'Half typed' })
  t.alike(editDraftOf(editDraftValue(mine, '')), { id: ID, n: 0, text: '' })
  for (const raw of ['', 'nope', '{"id":1,"text":"x"}', '{"id":"a"}', null, '[]']) {
    t.is(editDraftOf(raw), null, JSON.stringify(raw))
  }
})

test(
  'the drafts keep an edit under its own key, and forget it with the room',
  { skip: isBare },
  async (t) => {
    const store = new Map()
    const hadWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
    const hadStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
    Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true })
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: {
        get length() {
          return store.size
        },
        key: (i) => [...store.keys()][i] ?? null,
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key)
      }
    })
    const { module: drafts, dir } = await load('views/chat/drafts.js')
    t.teardown(() => {
      for (const [name, had] of [
        ['window', hadWindow],
        ['sessionStorage', hadStorage]
      ]) {
        if (had) Object.defineProperty(globalThis, name, had)
        else delete globalThis[name]
      }
      remove(dir)
    })
    const team = { id: 'r1', secure: null }
    drafts.saveDraft(team, 'what I was writing')
    drafts.saveEdit(team, '{"id":"m","n":0,"text":"edit"}')
    drafts.saveEdit(team, '{"id":"t","n":0,"text":"reply edit"}', 'root')
    t.is(drafts.draftOf(team), 'what I was writing', 'the draft is untouched by the edit')
    t.is(drafts.editOf(team), '{"id":"m","n":0,"text":"edit"}')
    t.is(drafts.editOf(team, 'root'), '{"id":"t","n":0,"text":"reply edit"}', 'a thread’s own')
    const secure = { id: 'r2', secure: { capacity: 2 } }
    drafts.saveEdit(secure, '{"id":"s","n":0,"text":"x"}')
    t.absent(
      [...store.keys()].some((key) => key.includes('r2')),
      'a secure room’s stays in memory'
    )
    t.is(drafts.editOf(secure), '{"id":"s","n":0,"text":"x"}')
    drafts.forget(team)
    t.is(drafts.editOf(team), '')
    t.is(drafts.editOf(team, 'root'), '')
    drafts.saveEdit(team, '{"id":"m","n":0,"text":"edit"}')
    drafts.saveEdit(team, '')
    t.is(drafts.editOf(team), '', 'let go of')
  }
)
