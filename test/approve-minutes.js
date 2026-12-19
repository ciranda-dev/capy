// Approving a call's minutes: only the room's shared minutes are approved, so the Minutes tab says
// whose text is on screen (with Yours · The room's when this computer's own differ) and the Approve
// block shows only under the room's; the confirm shows the whole text, turns Approve on once it was
// read to its end, and sends the digest the minutes came with ('approve-minutes'); the call's card
// in the room and the export say who approved them. The whole renderer, booted on the fake DOM
// (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const CY = 'c'.repeat(64)
const ROOM = 'e'.repeat(64)
const CALL = '100000000000002-0a0b0c0e'
const DIGEST = '3f9a2c1e' + '0'.repeat(52) + 'b7d4'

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
  const sentOf = (type) =>
    app.ipc.sent
      .map(({ data }) => {
        try {
          return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data))
        } catch {
          return null
        }
      })
      .filter((message) => message?.type === type)
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({ type: 'rooms', rooms: [{ id: ROOM, name: 'Room', invite: 'invite', info: {} }] })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2 },
      { key: CY, name: 'Cy', tag: 'cccc', look: 3 }
    ]
  })
  return { app, sentOf }
}

const minutes = (over = {}) => ({
  title: 'Planning',
  summary: 'We planned the release.',
  decisions: ['Ship on Friday'],
  actionItems: [{ task: 'Write the notes', owner: 'Bo', due: 'Friday' }],
  topics: [{ title: 'Release', summary: 'When it ships' }],
  openQuestions: [],
  nextSteps: ['Test it'],
  by: BO,
  at: Date.now() - 1000,
  model: 'qwen3-1.7b',
  digest: DIGEST,
  approvedBy: [],
  approvedEarlier: [],
  mayApprove: true,
  ...over
})

const notes = (over = {}) => ({
  type: 'notes',
  roomId: ROOM,
  callId: CALL,
  startedAt: Date.now() - 3600000,
  endedAt: Date.now() - 1800000,
  people: [{ key: ME }, { key: BO }],
  segments: [],
  marks: [],
  polls: [],
  meeting: null,
  minutes: minutes(over)
})

test('the Approve block, its confirm, and who approved', { skip: isBare }, async (t) => {
  const { app, sentOf } = await booted(t)
  const events = await app.load('js/events.js')
  events.emit('open-notes', { roomId: ROOM, callId: CALL })
  await app.settle(20)
  app.frame(notes())
  await app.settle(20)
  const source = document.querySelector('.notes-source')
  t.ok(source, 'the minutes say whose they are')
  t.ok(source.textContent.includes('AI on Bo’s computer'))
  t.ok(source.textContent.includes('The room’s minutes'))
  const block = () => document.querySelector('.notes-approve')
  t.ok(block(), 'the Approve block, under the room’s minutes')
  t.is(block().getAttribute('aria-label'), 'Approval')
  t.is(
    block().querySelector('.notes-approve__who').textContent,
    'Nobody approved these minutes yet'
  )
  t.ok(block().querySelector('.notes-approve__note').textContent.includes('before 1.0.21'))
  block().querySelector('.notes-approve__btn').click()
  await app.settle(20)
  const dialog = document.querySelector('.modal-dialog.approve-dialog')
  t.ok(dialog, 'Approve opens the confirm')
  t.ok(dialog.querySelector('.modal__sub').textContent.includes('It can’t be taken back.'))
  const text = dialog.querySelector('.approve-dialog__text')
  t.is(text.getAttribute('role'), 'region')
  t.ok(text.textContent.includes('We planned the release.'), 'the whole text')
  t.ok(text.textContent.includes('Ship on Friday'))
  t.ok(text.textContent.includes('Written by the AI on Bo’s computer'), 'whose AI wrote it')
  t.is(dialog.querySelector('.approve-dialog__digest-value').textContent, '3f9a2c1e…b7d4')
  const cancel = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')
  t.ok(cancel.hasAttribute('autofocus'), 'Cancel has the focus, never Approve')
  const approve = dialog.querySelector('.approve-dialog__approve')
  t.is(approve.getAttribute('aria-disabled'), null, 'a text that fits is read as it shows')

  // A refusal says why; Approve may go again
  approve.click()
  await app.settle(10)
  t.alike(sentOf('approve-minutes').at(-1), {
    type: 'approve-minutes',
    roomId: ROOM,
    callId: CALL,
    digest: DIGEST
  })
  t.is(approve.textContent, 'Approving…')
  app.frame({
    type: 'error',
    request: 'approve-minutes',
    roomId: ROOM,
    message: 'The minutes changed. Read them again before you approve them'
  })
  await app.settle(10)
  t.is(
    dialog.querySelector('.modal__error').textContent,
    'Couldn’t approve: The minutes changed. Read them again before you approve them'
  )
  approve.click()
  await app.settle(10)
  t.is(sentOf('approve-minutes').length, 2)
  app.frame({
    type: 'approvals',
    roomId: ROOM,
    approvals: { [CALL]: { digest: DIGEST, by: [ME], earlier: [] } }
  })
  await app.settle(20)
  t.absent(document.querySelector('.modal-dialog.approve-dialog'), 'approved: it closes')
  t.ok(sentOf('get-notes').length >= 2, 'the notes are read again')
  app.frame(notes({ approvedBy: [CY, ME], approvedEarlier: [BO] }))
  await app.settle(20)
  t.is(
    block().querySelector('.notes-approve__names').textContent,
    'Approved by you and Cy',
    'you first'
  )
  t.ok(block().querySelector('.notes-approve__mine').textContent.includes('You approved'))
  t.absent(block().querySelector('.notes-approve__btn'), 'nothing to undo')
  t.is(
    block().querySelector('.notes-approve__earlier').textContent,
    'Bo approved an earlier version'
  )

  // Muted: the names, no button, and why
  app.frame(notes({ approvedBy: [CY], mayApprove: false }))
  await app.settle(20)
  t.is(
    block().querySelector('.notes-approve__sub').textContent,
    'You can’t approve while you’re muted in this room'
  )
  t.absent(block().querySelector('.notes-approve__btn'))

  // An older worker gave no digest: nothing to approve
  app.frame(notes({ digest: undefined }))
  await app.settle(20)
  t.absent(block(), 'no digest, no block')
  t.alike(app.uncaught, [])
})

test('yours or the room’s, the card’s line and the export', { skip: isBare }, async (t) => {
  const { app } = await booted(t)
  const { sourceOf } = await app.load('js/views/call/approve.js')
  const shared = minutes()
  const words = {
    summary: shared.summary,
    decisions: shared.decisions,
    actionItems: shared.actionItems,
    topics: shared.topics,
    openQuestions: [],
    nextSteps: shared.nextSteps,
    title: 'Planning'
  }
  t.alike(sourceOf(null, null, 'mine'), { kind: null, roomShown: false }, 'no room’s minutes')
  t.alike(sourceOf(shared, null, 'mine'), { kind: 'room', roomShown: true })
  t.alike(
    sourceOf(shared, { minutes: { ...words } }, 'mine'),
    { kind: 'room', roomShown: true },
    'yours are the same words: they are the room’s'
  )
  t.alike(
    sourceOf(shared, { minutes: { ...words, summary: 'Other words' } }, 'mine'),
    { kind: 'choose', roomShown: false },
    'yours differ: a switch, yours on screen'
  )
  t.alike(sourceOf(shared, { minutes: { ...words, summary: 'Other words' } }, 'room'), {
    kind: 'choose',
    roomShown: true
  })

  // The call's card says who approved, under who came
  app.frame({ type: 'messages', roomId: ROOM, messages: [] })
  app.frame({
    type: 'calls',
    roomId: ROOM,
    calls: [
      {
        id: CALL,
        startedAt: Date.now() - 3600000,
        endedAt: Date.now() - 1800000,
        people: [ME, BO],
        segments: 0,
        minutes: { title: 'Planning' },
        recap: {
          title: 'Planning',
          people: [ME, BO],
          plannedMin: 0,
          lengthMs: 1800000,
          decisions: [],
          tasks: [],
          checks: [],
          undiscussed: [],
          agenda: [],
          meetingId: null,
          occurrence: null
        }
      }
    ]
  })
  app.frame({
    type: 'approvals',
    roomId: ROOM,
    approvals: { [CALL]: { digest: DIGEST, by: [BO, CY], earlier: [] } }
  })
  await app.settle(30)
  const line = document.querySelector('.recap-card__approved')
  t.ok(line, 'the call’s card has the line')
  t.is(line.textContent, 'Minutes approved by Bo and Cy')

  // The export: right after the AI's note, who approved and the digest their approvals name
  const { notesMarkdown, notesHtml } = await app.load('js/export.js')
  const doc = {
    eyebrow: 'CALL NOTES',
    title: 'Planning',
    when: 'Today',
    date: '',
    people: ['Ana', 'Bo'],
    minutes: {
      by: 'Bo',
      summary: 'We planned the release.',
      approved: { names: ['Ana', 'Cy'], digest: DIGEST }
    }
  }
  const md = notesMarkdown(doc)
  t.ok(md.includes('> ✓ Approved by Ana and Cy'))
  t.ok(
    md.includes('> Minutes digest (BLAKE2b-256 of the room’s minutes record): `' + DIGEST + '`'),
    'the digest whole'
  )
  t.ok(md.indexOf('> ✦') < md.indexOf('> ✓'), 'after the AI note')
  const html = notesHtml(doc)
  t.ok(html.includes('class="ai__approved"'))
  t.ok(html.includes(DIGEST))
  const none = notesMarkdown({ ...doc, minutes: { ...doc.minutes, approved: null } })
  t.absent(none.includes('Approved by'), 'never "approved by nobody"')
  t.alike(app.uncaught, [])
})
