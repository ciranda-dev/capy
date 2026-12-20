const DELAYS = [1000, 5000, 30000]
const STABLE = 2 * 60 * 1000

function createReviver({ delays = DELAYS, stable = STABLE, now = () => performance.now() } = {}) {
  let tries = 0
  let restarted = false
  let bootedAt = null
  let gaveUp = false

  return {
    spawned({ again = false } = {}) {
      restarted = again
      bootedAt = null
      if (!again) gaveUp = false
    },
    booted() {
      bootedAt = now()
    },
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
