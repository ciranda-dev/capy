const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'chat', 'missed-plan.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const names = [...SOURCE.matchAll(/^(?:async function|function|const) (\w+)/gm)].map((m) => m[1])
const plan = new Function(SOURCE + `\nreturn { ${names.join(', ')} }`)()

const ANA = 'a'.repeat(64)
const BEA = 'b'.repeat(64)
const CARLA = 'c'.repeat(64)
const RECAP = {
  title: 'Beta review',
  host: ANA,
  people: [ANA, BEA],
  decisions: [{ id: 'd1', text: 'Ship on Friday', momentMs: 6000 }],
  tasks: [
    { id: 't1', title: 'Release notes', owner: CARLA, due: 'Thu' },
    { id: 't2', title: 'Book the room', owner: 'Someone outside', due: '' },
    { id: 't3', title: 'Clean up', owner: null, due: null }
  ]
}
const call = (fields = {}) => ({ id: 'c1', endedAt: 2, recap: RECAP, minutes: null, ...fields })

test('should offer what you missed on the room’s newest recap only, to who was not in it', (t) => {
  const newest = call()
  const older = call({ id: 'c0' })
  t.is(
    plan.missedOf([{ id: 'x' }, newest, older], CARLA),
    newest,
    'a call with no recap is skipped'
  )
  t.is(plan.missedOf([newest], ANA), null, 'who came saw it')
  t.is(plan.missedOf([call({ endedAt: null })], CARLA), null, 'a call still on')
  t.is(plan.missedOf([], CARLA), null)
  t.is(plan.missedOf(null, CARLA), null)
  t.is(plan.missedOf([newest], null), null, 'nobody signed in')
  const came = call({ id: 'c0', recap: { ...RECAP, people: [BEA] } })
  t.is(plan.missedOf([call(), came], ANA), null, 'never an older call you missed')
})

test('should offer the follow-up to who ran the call, once it is over', (t) => {
  t.ok(plan.mayFollowUp(call(), ANA))
  t.absent(plan.mayFollowUp(call(), BEA), 'another person who came')
  t.absent(plan.mayFollowUp(call({ endedAt: null }), ANA))
  t.absent(plan.mayFollowUp(call({ recap: { ...RECAP, host: null } }), ANA))
  t.absent(plan.mayFollowUp(call(), null))
  const empty = { ...RECAP, decisions: [], tasks: [] }
  t.absent(plan.mayFollowUp(call({ recap: empty }), ANA), 'nothing to follow up on')
  t.ok(plan.mayFollowUp(call({ recap: empty, minutes: { title: 'Beta' } }), ANA), 'the minutes')
})

test('should read the recap again when its minutes title or marks change', (t) => {
  const key = plan.keyOf(call())
  t.is(plan.keyOf(call()), key)
  t.not(plan.keyOf(call({ minutes: { title: 'Beta' } })), key, 'the minutes were written')
  const more = { ...RECAP, decisions: [...RECAP.decisions, { id: 'd2', text: 'Freeze' }] }
  t.not(plan.keyOf(call({ recap: more })), key, 'a decision was marked')
  const edited = { ...RECAP, decisions: [{ id: 'd1', text: 'Ship on Monday' }] }
  t.not(plan.keyOf(call({ recap: edited })), key, 'a decision was edited')
  const moved = { ...RECAP, tasks: [{ ...RECAP.tasks[0], owner: ANA, due: 'Fri' }] }
  t.not(plan.keyOf(call({ recap: moved })), key, 'a task changed hands')
})

test('should hand the model names, never keys, and only the minutes’ own fields', (t) => {
  const names = { [ANA]: 'Ana', [BEA]: 'Bea', [CARLA]: 'Carla' }
  const minutes = {
    title: 'Beta',
    summary: 'We ship.',
    decisions: ['Ship'],
    actionItems: [],
    openQuestions: ['Who tests?'],
    nextSteps: [],
    by: ANA,
    digest: 'x'
  }
  const facts = plan.factsOf({ recap: RECAP, minutes, me: CARLA, nameOf: (key) => names[key] })
  t.is(facts.title, 'Beta review')
  t.is(facts.you, 'Carla')
  t.alike(facts.came, ['Ana', 'Bea'])
  t.alike(Object.keys(facts.minutes), [
    'title',
    'summary',
    'decisions',
    'actionItems',
    'openQuestions',
    'nextSteps'
  ])
  t.alike(facts.decisions, ['Ship on Friday'])
  t.alike(facts.tasks, [
    { title: 'Release notes', owner: 'Carla', due: 'Thu' },
    { title: 'Book the room', owner: 'Someone outside', due: '' },
    { title: 'Clean up', owner: '', due: '' }
  ])
  const bare = plan.factsOf({ recap: { people: [] }, minutes: null, me: null, nameOf: () => '' })
  t.alike(bare, { title: '', you: '', came: [], minutes: null, decisions: [], tasks: [] })
  t.absent(plan.hasFacts(bare), 'nothing to catch up on')
  t.absent(plan.hasFacts({ ...bare, minutes: { title: ' ', decisions: [] } }), 'empty minutes')
  t.ok(plan.hasFacts({ ...bare, minutes: { actionItems: [{ task: 'Ship' }] } }))
  t.ok(plan.hasFacts({ ...bare, tasks: [{}] }))
})

test('should put each open question at the moment it was asked, when it was heard', (t) => {
  const minutes = { openQuestions: ['Who tests?', '  ', 'Which date?', 5] }
  const moments = { openQuestions: [{ key: ANA, startMs: 20000 }, null, null, null] }
  t.alike(plan.questionsOf(minutes, moments), [
    { text: 'Who tests?', momentMs: 20000 },
    { text: 'Which date?', momentMs: null }
  ])
  t.alike(
    plan.questionsOf(minutes, null).map((q) => q.momentMs),
    [null, null]
  )
  t.alike(plan.questionsOf(null, moments), [])
})
