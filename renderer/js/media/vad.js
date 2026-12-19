const ATTACK = 3
const HANGOVER = 15
const MARGIN = 12
const MIN_DB = -55
const MAX_FLOOR = -40
const QUIET_RISE = 0.02
const SPEECH_RISE = 0.0005

export function createVad(onChange) {
  let floor = -70
  let run = 0
  let quiet = 0
  let talking = false

  return {
    push(samples) {
      let sum = 0
      for (const sample of samples) sum += sample * sample
      const db = 10 * Math.log10(sum / samples.length || 1e-10)
      const speech = db > Math.max(floor + MARGIN, MIN_DB)
      if (db < floor) floor = db
      else floor = Math.min(MAX_FLOOR, floor + (db - floor) * (speech ? SPEECH_RISE : QUIET_RISE))

      run = speech ? run + 1 : 0
      quiet = speech ? 0 : quiet + 1
      if (!talking && run >= ATTACK) {
        talking = true
        onChange(true)
      } else if (talking && quiet >= HANGOVER) {
        talking = false
        onChange(false)
      }
    },
    reset() {
      run = 0
      quiet = 0
      if (!talking) return
      talking = false
      onChange(false)
    }
  }
}
