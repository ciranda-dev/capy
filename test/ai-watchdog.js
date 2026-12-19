const test = require('brittle')
const fs = require('fs')
const path = require('path')

// A job the AI worker never finishes must not leave a panel on "writing…" for ever, and a long one
// that is still going must not be cut (renderer/js/ai.js). The window's client is plain ES modules,
// so it is read and evaluated here with its imports handed in, as test/deck-state.js does, on a
// clock the test moves.
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'ai.js')
// media/adapt.js, the real one (pure, no imports): ai.js's createStrain
const ADAPT = path.join(__dirname, '..', 'renderer', 'js', 'media', 'adapt.js')

function adapt() {
  const source = fs.readFileSync(ADAPT, 'utf8').replace(/^export /gm, '')
  return new Function(source + '\nreturn { createStrain }')()
}

// ai-models.js, the real one: what ai.js imports of it
function models() {
  const file = path.join(__dirname, '..', 'renderer', 'js', 'ai-models.js')
  const source = fs.readFileSync(file, 'utf8')
  const names = [...source.matchAll(/^export (?:function|const) (\w+)/gm)].map((m) => m[1])
  const body = source.replace(/^import[\s\S]*?from\s+'[^']+'\s*$/gm, '').replace(/^export /gm, '')
  return new Function('t', 'liveWords', body + `\nreturn { ${names.join(', ')} }`)(
    (text) => text,
    (build) => build()
  )
}

function load() {
  const source = fs
    .readFileSync(FILE, 'utf8')
    .replace(/^import[\s\S]*?from\s+'[^']+'\s*$/gm, '')
    .replace(/^export /gm, '')
  let now = 1000
  let timers = []
  let nextTimer = 1
  const clock = {
    setInterval: (fn, ms) => {
      const timer = { id: nextTimer++, fn, ms, at: now + ms }
      timers.push(timer)
      return timer.id
    },
    clearInterval: (id) => (timers = timers.filter((timer) => timer.id !== id)),
    advance(ms) {
      const end = now + ms
      for (;;) {
        const due = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0]
        if (!due) break
        now = due.at
        due.at += due.ms
        due.fn()
      }
      now = end
    }
  }
  const sent = []
  let toWindow = null
  const bridge = {
    startWorker() {},
    onWorkerIPC: (worker, fn) => {
      toWindow = fn
      return () => {}
    },
    onWorkerStderr: () => () => {},
    onWorkerExit: () => () => {},
    writeWorkerIPC: (worker, data) => sent.push(JSON.parse(data))
  }
  const scope = {
    ...models(),
    createStrain: adapt().createStrain,
    window: { bridge, btoa: (text) => text },
    settings: { get: () => '', set() {}, onChange() {} },
    t: (text) => text,
    liveWords: (build) => build(), // js/i18n.js's tables in one language here
    attempt: (fn, fallback) => {
      try {
        return fn()
      } catch {
        return fallback
      }
    },
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    Date: { now: () => now },
    // frames go in as text here (Bare and Node alike)
    TextDecoder: class {
      decode(text) {
        return text
      }
    }
  }
  const keys = Object.keys(scope)
  const ai = new Function(
    ...keys,
    source + '\nreturn { translate, isStalled, onStall, WATCH, askMeetings }'
  )(...keys.map((key) => scope[key]))
  const say = (message) => toWindow(JSON.stringify(message))
  return { ai, clock, sent, say }
}

const settled = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error })
  )

test('a silent AI worker is asked once, then the jobs waiting on it fail with Try again', async (t) => {
  const { ai, clock, sent } = load()
  const stalls = []
  ai.onStall((on) => stalls.push(on))
  const job = settled(ai.translate('hola', { to: 'en' }))
  clock.advance(ai.WATCH.QUIET_MS + ai.WATCH.EVERY_MS)
  t.ok(
    sent.some((message) => message.t === 'status'),
    'after a quiet while the worker is asked how it is'
  )
  t.is(ai.isStalled(), false, 'not stalled yet')
  clock.advance(ai.WATCH.PROBE_MS + ai.WATCH.EVERY_MS)
  const { error } = await job
  t.ok(error, 'no word for the question either: the job fails')
  t.is(error.message, 'The AI stopped answering.')
  t.ok(error.stalled, 'and says it stalled, so the panel offers Try again')
  t.is(ai.isStalled(), true)
  t.alike(stalls, [true])
})

test('a long job that keeps saying something is never cut, and a word ends a stall', async (t) => {
  const { ai, clock, say } = load()
  const job = ai.askMeetings('space', 'what did we decide?')
  const result = settled(job.promise)
  const id = 'ask:1'
  // ten minutes of an answer coming slowly, a token every 20 s
  for (let i = 0; i < 30; i++) {
    clock.advance(20000)
    say({ t: 'answer-delta', id, text: 'word ' })
  }
  say({ t: 'answer', id, text: 'done', citations: [] })
  const { value, error } = await result
  t.absent(error, 'not failed')
  t.is(value.text, 'done', 'the answer came')

  // A worker that answers its status between the steps of a long job keeps it alive too
  const quiet = settled(ai.translate('x', { to: 'en' }))
  clock.advance(ai.WATCH.QUIET_MS + ai.WATCH.EVERY_MS)
  say({ t: 'status', asr: {}, llm: {}, memory: null })
  clock.advance(ai.WATCH.PROBE_MS + ai.WATCH.EVERY_MS)
  say({ t: 'translated', id: 'nmt:2', text: 'x' })
  t.absent((await quiet).error, 'a worker that answered the question is not stalled')

  // after a stall, anything the worker says clears it
  const lost = settled(ai.translate('y', { to: 'en' }))
  clock.advance(ai.WATCH.QUIET_MS + ai.WATCH.PROBE_MS + 3 * ai.WATCH.EVERY_MS)
  t.ok((await lost).error?.stalled, 'stalled')
  say({ t: 'progress', kind: 'llm', percentage: 1 })
  t.is(ai.isStalled(), false, 'a word from the worker clears it')
})
