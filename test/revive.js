const test = require('brittle')
const { createReviver, DELAYS, STABLE } = require('../electron/revive')

// the main worker comes back by itself after a crash, with backoff, and never in a loop

function clock() {
  let at = 0
  return { now: () => at, tick: (ms) => (at += ms) }
}

test('should start a worker that booted again after 1 s, 5 s and 30 s, then give up', (t) => {
  const c = clock()
  const r = createReviver({ now: c.now })
  t.alike(DELAYS, [1000, 5000, 30000])
  r.spawned()
  r.booted()
  t.alike(r.exited(null), { action: 'restart', delay: 1000, attempt: 1 }, 'a native crash')
  r.spawned({ again: true })
  r.booted()
  t.alike(r.exited(134), { action: 'restart', delay: 5000, attempt: 2 })
  r.spawned({ again: true })
  t.alike(r.exited(1), { action: 'restart', delay: 30000, attempt: 3 }, 'one that fails at boot')
  r.spawned({ again: true })
  t.alike(r.exited(1), { action: 'give-up' })
  t.ok(r.gaveUp)
  r.reset()
  t.absent(r.gaveUp, 'Restart starts the count over')
  r.spawned({ again: true })
  r.booted()
  t.is(r.exited(1).delay, 1000)
})

test('should start the count over for a worker that ran a while', (t) => {
  const c = clock()
  const r = createReviver({ now: c.now })
  r.spawned()
  r.booted()
  r.exited(1)
  r.spawned({ again: true })
  r.booted()
  r.exited(1)
  r.spawned({ again: true })
  r.booted()
  c.tick(STABLE)
  t.alike(
    r.exited(1),
    { action: 'restart', delay: 1000, attempt: 1 },
    'a crash a day never runs out'
  )
})

test('should never start it again while quitting, updating, asked to stop, or before a first boot', (t) => {
  const r = createReviver()
  r.spawned()
  t.alike(r.exited(1), { action: 'none', why: 'never-booted' }, 'the failure screen instead')
  r.booted()
  t.alike(r.exited(1, { quitting: true }), { action: 'none', why: 'quitting' })
  t.alike(r.exited(1, { updating: true }), { action: 'none', why: 'updating' })
  t.alike(r.exited(0), { action: 'none', why: 'asked' })
  t.is(r.exited(1).action, 'restart', 'otherwise it comes back')
})

test('should forget giving up once the app spawns a worker of its own', (t) => {
  const r = createReviver({ delays: [10] })
  r.spawned()
  r.booted()
  r.exited(1)
  r.spawned({ again: true })
  t.is(r.exited(1).action, 'give-up')
  r.spawned()
  t.absent(r.gaveUp)
})
