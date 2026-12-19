// Reports (mobile 0.0.4, D2; renderer/js/report-rules.js): what may be reported to a room's owner
// and admins, the phone's rules (capy-mobile's reportRules.ts) with the desktop's message fields.
// The worker checks every one again
const test = require('brittle')
const fs = require('fs')
const path = require('path')

const source = fs.readFileSync(
  path.join(__dirname, '..', 'renderer', 'js', 'report-rules.js'),
  'utf8'
)
// An ES module with no imports, read and evaluated here as test/limits.js does
// eslint-disable-next-line no-new-func
const rules = new Function(
  source.replace(/^export /gm, '') + '\nreturn { REASONS, mayReportMessage, mayReportPerson }'
)()

const KEY = 'ab'.repeat(32)
const open = { secure: null, banned: false }
const message = { id: '001760000000000-0a0b0c0d', from: KEY, verified: true }

test('the reasons are the worker’s', (t) => {
  t.alike(rules.REASONS, require('capy-worker/lib/reports').REASONS)
})

test('someone else’s signed message in an open room may be reported, and nothing else', (t) => {
  const { mayReportMessage } = rules
  t.ok(mayReportMessage(open, message))
  t.absent(mayReportMessage(open, null))
  t.absent(mayReportMessage(null, message))
  t.absent(mayReportMessage({ secure: { capacity: 2 } }, message), 'a secure room has none')
  t.absent(mayReportMessage({ ...open, banned: true }, message), 'nor a room that removed you')
  t.absent(mayReportMessage(open, { ...message, mine: true }), 'your own')
  t.absent(mayReportMessage(open, { ...message, verified: false }), 'one nobody signed')
  t.absent(mayReportMessage(open, { ...message, verified: undefined }))
  t.absent(mayReportMessage(open, { ...message, deleted: true }))
  t.absent(mayReportMessage(open, { ...message, locked: true }), 'one this computer can’t read')
  t.absent(mayReportMessage(open, { ...message, refused: 'long' }))
  t.absent(mayReportMessage(open, { ...message, left: true }), 'Capy’s own lines')
  t.absent(mayReportMessage(open, { ...message, renamed: 'New' }))
  t.absent(mayReportMessage(open, { ...message, pictured: 'removed' }))
  t.absent(mayReportMessage(open, { ...message, meeting: { id: 'm' } }), 'a meeting’s card')
  t.absent(mayReportMessage(open, { ...message, from: 'writer' }))
})

test('someone else in an open room may be reported from their card', (t) => {
  const { mayReportPerson } = rules
  t.ok(mayReportPerson(open, { key: KEY }))
  t.absent(mayReportPerson(open, { key: KEY, me: true }))
  t.absent(mayReportPerson(open, { key: KEY, banned: true }), 'nor someone the room removed')
  t.absent(mayReportPerson(open, null))
  t.absent(mayReportPerson(null, { key: KEY }))
  t.absent(mayReportPerson({ secure: { capacity: 4 } }, { key: KEY }), 'never in a secure room')
  t.absent(mayReportPerson({ banned: true }, { key: KEY }))
  t.absent(mayReportPerson(open, { key: 'nope' }))
})
