// The order someone's voice is decoded in: an Opus decoder needs its frames in order, but messages can arrive
// late, twice or not at all, so frames wait here by sequence number. A missing one is waited for until HOLD frames
// after it are here or HOLD_MS pass, and then counted as lost.
const HOLD = 2
const HOLD_MS = 40
const RESTART = 50 // frames: a sequence number further off than this means the sender started over

// createReorder(deliver) → { push(seq, bytes), close() }. deliver(bytes, lost) gets each frame
// in order, with how many frames were lost just before it
export function createReorder(deliver) {
  const waiting = new Map() // seq -> bytes
  let next = null // the frame whose turn it is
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
        giveUp = false // a later gap gets its own wait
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
        return // its turn has passed, or it came twice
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
