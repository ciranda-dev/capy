// Voice activity on your own microphone: each participant processes their own audio, so who is talking is decided where the
// voice is clean, before Opus. Each 20 ms piece counts as speech when it is clearly louder than the room's noise, which the detector
// learns as it goes. Talking starts after ATTACK pieces of speech in a row and stops after HANGOVER of quiet, so a breath between
// words isn't a stop.
const ATTACK = 3 // pieces: 60 ms
const HANGOVER = 15 // pieces: 300 ms (talk.js in the worker counts on it)
const MARGIN = 12 // dB over the noise floor that counts as speech
const MIN_DB = -55 // dBFS: quieter than this is never speech, whatever the floor
const MAX_FLOOR = -40 // dBFS: the floor never rises into the level of a voice
const QUIET_RISE = 0.02 // the floor follows the room's noise by this share of the gap per quiet piece…
const SPEECH_RISE = 0.0005 // …and only creeps up while someone talks; it drops at once

// createVad(onChange) → { push(samples), reset() }. onChange(talking) gets each change
export function createVad(onChange) {
  let floor = -70
  let run = 0 // speech pieces in a row
  let quiet = 0 // quiet pieces in a row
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
    // Muted or stopped: not talking, from now
    reset() {
      run = 0
      quiet = 0
      if (!talking) return
      talking = false
      onChange(false)
    }
  }
}
