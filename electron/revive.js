// Restarts the main worker when it exits on its own after booting (a native crash, the system killing it for memory):
// after 1 s, 5 s, then 30 s, and after a third failure in a row it gives up and the window offers a Restart button.
// A worker that ran a while (STABLE) before it stopped starts the count over.
//
// Never restarted:
// - while the app quits or an update restarts it;
// - after a first start that never booted: the window shows its failure screen, and a boot failure would repeat;
// - after exit code 0: it was told to stop.
//
// The new worker is spawned only once the old process is gone, so two never hold the same corestore.
// Pure: the clock comes in, and main does the spawning (electron/main.js).
const DELAYS = [1000, 5000, 30000]
const STABLE = 2 * 60 * 1000 // ms of running after its boot that make a worker good again

function createReviver({ delays = DELAYS, stable = STABLE, now = Date.now } = {}) {
  let tries = 0 // starts again in a row that haven't lasted
  let restarted = false // the worker running now is one this started again
  let bootedAt = null // when the worker running now said 'booted'
  let gaveUp = false

  return {
    // A worker was spawned: by the app at launch, or by a restart (`again`)
    spawned({ again = false } = {}) {
      restarted = again
      bootedAt = null
      if (!again) gaveUp = false
    },
    booted() {
      bootedAt = now()
    },
    // It exited: { action: 'restart', delay, attempt } | { action: 'give-up' } | { action: 'none', why }
    exited(code, { quitting = false, updating = false } = {}) {
      if (quitting) return { action: 'none', why: 'quitting' }
      if (updating) return { action: 'none', why: 'updating' }
      if (code === 0) return { action: 'none', why: 'asked' }
      if (bootedAt === null && !restarted) return { action: 'none', why: 'never-booted' }
      if (bootedAt !== null && now() - bootedAt >= stable) tries = 0
      if (tries >= delays.length) {
        gaveUp = true
        return { action: 'give-up' }
      }
      const delay = delays[tries++]
      return { action: 'restart', delay, attempt: tries }
    },
    reset() {
      tries = 0
      gaveUp = false
    },
    get gaveUp() {
      return gaveUp
    }
  }
}

module.exports = { createReviver, DELAYS, STABLE }
