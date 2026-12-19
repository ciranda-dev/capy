const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/views/call/follow-plan.js: who is worth a catch-up and what they missed, the
// transcript as the AI worker reads it, and the pace of the live summary. It is an ES module with
// no imports, so it is read and evaluated here, as test/models.js does

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'call', 'follow-plan.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const names = [...SOURCE.matchAll(/^(?:async function|function|const) (\w+)/gm)].map((m) => m[1])
const plan = new Function(SOURCE + `\nreturn { ${names.join(', ')} }`)()

const seg = (key, startMs, text, endMs = startMs + 2000) => ({ key, startMs, endMs, text })
const words = (n) => Array.from({ length: n }, (_, i) => 'word' + i).join(' ')

test('should count words and keep only spoken segments inside the span, by start', (t) => {
  t.is(plan.wordsOf('  one two   three '), 3)
  t.is(plan.wordsOf('今日は会議を始めましょう。'), 7, 'Japanese: Unicode word breaks')
  t.is(plan.wordsOf('我们明天开会。 ok'), 4)
  t.is(plan.wordsOf('هل المشروع جاهز؟'), 3, 'Arabic has spaces')
  t.is(plan.wordsOf(''), 0)
  t.is(plan.wordsOf(null), 0)
  const segments = [
    seg('b', 5000, 'later'),
    seg('a', 1000, 'first'),
    seg('a', 2000, '   '),
    seg('a', 3000, null),
    { key: 'a', startMs: 'x', text: 'no time' },
    seg('a', 9000, 'too late')
  ]
  t.alike(
    plan.spokenOf(segments, { fromMs: 500, upToMs: 9000 }).map((s) => s.text),
    ['first', 'later']
  )
  t.alike(plan.spokenOf('nope'), [])
  t.is(plan.spokenOf(segments).length, 3)
  t.is(plan.totalWords(segments), 4)
})

test('should catch up only someone who joined late after enough was said', (t) => {
  const said = [seg('a', 1000, words(40)), seg('b', 40000, words(40)), seg('a', 130000, words(50))]
  const late = plan.catchUpPlan({ segments: said, joinedMs: 120000 })
  t.ok(late.worth)
  t.is(late.words, 80)
  t.is(late.segments.length, 2, 'what was said after they came is not what they missed')
  t.is(late.ms, 120000)

  t.absent(plan.catchUpPlan({ segments: said, joinedMs: 60000 }).worth, 'a call 60 s old')
  t.absent(
    plan.catchUpPlan({ segments: [seg('a', 1000, words(20))], joinedMs: 200000 }).worth,
    'too few words'
  )
  // somebody who left and came back is caught up from when they left
  const again = plan.catchUpPlan({ segments: said, joinedMs: 120000, fromMs: 30000 })
  t.is(again.words, 40)
  t.absent(again.worth, '40 words are not enough')
  t.is(plan.catchUpPlan({ segments: said, joinedMs: NaN }).ms, 0)
  t.is(plan.catchUpPlan({ segments: said, joinedMs: 1000, fromMs: 5000 }).ms, 0)
})

test('should turn the window segments into a transcript with names', (t) => {
  const out = plan.transcriptOf([seg('b', 2000, 'two'), seg('a', 1000, 'one')], (key) => 'N' + key)
  t.alike(out, [
    { name: 'Na', startMs: 1000, endMs: 3000, text: 'one' },
    { name: 'Nb', startMs: 2000, endMs: 4000, text: 'two' }
  ])
  const part = plan.transcriptOf([seg('b', 2000, 'two'), seg('a', 1000, 'one')], String, {
    upToMs: 2000
  })
  t.is(part.length, 1)
})

test('should pace the live summary: every few minutes, on new words, slower when slow', (t) => {
  const now = 1000000
  t.absent(plan.livePlan({ now, words: 0 }).due, 'nothing said')
  t.ok(plan.livePlan({ now, words: 10 }).due, 'the first one')
  const base = { now, lastAt: now - 60000, lastWords: 100, words: 200 }
  t.alike(plan.livePlan(base), { due: false, waitMs: plan.LIVE_EVERY_MS - 60000 })
  t.ok(plan.livePlan({ ...base, lastAt: now - plan.LIVE_EVERY_MS }).due)
  t.alike(
    plan.livePlan({ ...base, lastAt: now - plan.LIVE_EVERY_MS, words: 110 }),
    { due: false, waitMs: Infinity },
    'too few new words'
  )
  // a run that took 60 s waits 8 minutes, not 3
  const slow = plan.livePlan({ ...base, lastAt: now - 4 * 60000, lastRunMs: 60000 })
  t.absent(slow.due)
  t.is(slow.waitMs, 60000 * plan.LIVE_BACKOFF - 4 * 60000)
  // asked for: no wait, no new words, but not twice in a row
  t.ok(plan.livePlan({ ...base, manual: true, words: 100, lastAt: now - 30000 }).due)
  const hurry = plan.livePlan({ ...base, manual: true, lastAt: now - 5000 })
  t.alike(hurry, { due: false, waitMs: plan.LIVE_NOW_MS - 5000 })
})
