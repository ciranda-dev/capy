const HOLD = 2
const HOLD_MS = 40
const RESTART = 50

export function createReorder(deliver) {
  const waiting = new Map()
  let next = null
  let lost = 0
  let timer = null

  function release(giveUp) {
    clearTimeout(timer)
    timer = null
    while (waiting.size > 0) {
      if (waiting.has(next)) {
        const bytes = waiting.get(next)
        waiting.delete(next)
        deliver(bytes, lost)
        lost = 0
        giveUp = false
      } else if (giveUp || waiting.size >= HOLD) {
        lost++
      } else {
        timer = setTimeout(() => release(true), HOLD_MS)
        return
      }
      next = (next + 1) >>> 0
    }
  }

  return {
    push(seq, bytes) {
      const ahead = next === null ? 0 : (seq - next) | 0
      if (next === null || Math.abs(ahead) > RESTART) {
        waiting.clear()
        lost = 0
        next = seq
      } else if (ahead < 0 || waiting.has(seq)) {
        return
      }
      waiting.set(seq, bytes)
      release(false)
    },
    close() {
      clearTimeout(timer)
      waiting.clear()
    }
  }
}
