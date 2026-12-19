// The sounds of a call, made with Web Audio so the app ships no audio files: the ringback you hear while your call
// waits for someone, the ring when someone calls you, a short chime when someone joins or leaves, and a capybara's
// chirp for a new message. Each loop returns a function that stops it. They play on the speaker picked in Audio & video.
import { useSpeaker } from './devices.js'
import { report } from '../safe.js'

let context = null

function audio() {
  if (!context) {
    context = new window.AudioContext()
    useSpeaker(context)
  }
  if (context.state === 'suspended') context.resume().catch(() => {}) // no sound, no error
  return context
}

// The speaker changed: the sounds follow it
export function applySpeaker() {
  if (context) return useSpeaker(context)
}

// One soft note into `out`: a sine with a little of its octave, a quick attack and a long
// fall, so it rings like a bell instead of beeping
function note(out, at, freq, length, gain) {
  const ctx = out.context
  const env = ctx.createGain()
  env.gain.setValueAtTime(0, at)
  env.gain.linearRampToValueAtTime(gain, at + 0.012)
  env.gain.exponentialRampToValueAtTime(0.0001, at + length)
  env.connect(out)
  for (const [multiple, share] of [
    [1, 1],
    [2, 0.18]
  ]) {
    const osc = ctx.createOscillator()
    const level = ctx.createGain()
    osc.frequency.value = freq * multiple
    level.gain.value = share
    osc.connect(level)
    level.connect(env)
    osc.start(at)
    osc.stop(at + length + 0.05)
  }
}

// One short sliding whistle: from `from` Hz up (or down) to `to`, quick in and out
function glide(out, at, from, to, length, gain) {
  const ctx = out.context
  const env = ctx.createGain()
  env.gain.setValueAtTime(0, at)
  env.gain.linearRampToValueAtTime(gain, at + 0.008)
  env.gain.exponentialRampToValueAtTime(0.0001, at + length)
  env.connect(out)
  const osc = ctx.createOscillator()
  osc.frequency.setValueAtTime(from, at)
  osc.frequency.exponentialRampToValueAtTime(to, at + length * 0.8)
  osc.connect(env)
  osc.start(at)
  osc.stop(at + length + 0.05)
}

// A steady tone with soft edges: the "tuuu" of a phone that rings on the other end
function hum(out, at, freqs, length, gain) {
  const ctx = out.context
  const env = ctx.createGain()
  env.gain.setValueAtTime(0, at)
  env.gain.linearRampToValueAtTime(gain, at + 0.08)
  env.gain.setValueAtTime(gain, at + length - 0.12)
  env.gain.linearRampToValueAtTime(0, at + length)
  env.connect(out)
  for (const freq of freqs) {
    const osc = ctx.createOscillator()
    osc.frequency.value = freq
    osc.connect(env)
    osc.start(at)
    osc.stop(at + length + 0.05)
  }
}

// Plays round(at) every `every` seconds until stopped, scheduling a little ahead
function loop(round, every) {
  const ctx = audio()
  const out = ctx.createGain()
  out.connect(ctx.destination)
  let next = ctx.currentTime + 0.05
  const schedule = () => {
    while (next < ctx.currentTime + 0.6) {
      round(out, next)
      next += every
    }
  }
  schedule()
  const timer = setInterval(() => {
    try {
      schedule()
    } catch (err) {
      report(err)
    }
  }, 200)
  return () => {
    clearInterval(timer)
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.03) // fades what is already scheduled
    setTimeout(() => out.disconnect(), 300)
  }
}

// While your call waits for someone to join: a low two-tone hum, every 3 seconds
export function ringback() {
  return loop((out, at) => hum(out, at, [440, 480], 1.1, 0.05), 3)
}

// Someone is calling you: a rising four-note chime, every 2.4 seconds
export function ringtone() {
  return loop((out, at) => {
    const notes = [659.25, 830.61, 987.77, 1318.51] // E5 G#5 B5 E6
    notes.forEach((freq, i) => note(out, at + i * 0.11, freq, 0.9, 0.11))
    notes.slice(1).forEach((freq, i) => note(out, at + 0.62 + i * 0.11, freq, 0.9, 0.08))
  }, 2.4)
}

// Someone joined (up) or left (down) the call you're in; 'ask' and 'record' below
export function chime(kind) {
  const ctx = audio()
  const out = ctx.createGain()
  out.connect(ctx.destination)
  const at = ctx.currentTime + 0.02
  // someone asks to join: a quiet two-note, lower and shorter than the join chime
  if (kind === 'ask') {
    note(out, at, 392.0, 0.3, 0.05) // G4
    note(out, at + 0.09, 523.25, 0.36, 0.05) // C5
    setTimeout(() => out.disconnect(), 900)
    return
  }
  // someone started recording the call: three even notes, unlike any other
  if (kind === 'record') {
    note(out, at, 659.25, 0.4, 0.08) // E5
    note(out, at + 0.16, 659.25, 0.4, 0.08)
    note(out, at + 0.32, 880, 0.5, 0.08) // A5
    setTimeout(() => out.disconnect(), 1200)
    return
  }
  const [first, second] = kind === 'join' ? [523.25, 783.99] : [783.99, 523.25] // C5 G5
  note(out, at, first, 0.5, 0.08)
  note(out, at + 0.12, second, 0.6, 0.08)
  setTimeout(() => out.disconnect(), 1200)
}

// A hand went up in your call: two quick bright bells, everyone's attention
export function handUp() {
  const ctx = audio()
  const out = ctx.createGain()
  out.connect(ctx.destination)
  const at = ctx.currentTime + 0.02
  note(out, at, 1046.5, 0.45, 0.09) // C6
  note(out, at + 0.1, 1318.51, 0.6, 0.09) // E6
  setTimeout(() => out.disconnect(), 1200)
}

// A new message: a drop into the hot spring, then a capybara's two little rising squeaks
export function chirp() {
  const ctx = audio()
  const out = ctx.createGain()
  out.connect(ctx.destination)
  const at = ctx.currentTime + 0.02
  glide(out, at, 320, 760, 0.09, 0.14) // the drop
  glide(out, at + 0.13, 880, 1320, 0.07, 0.09)
  glide(out, at + 0.23, 980, 1560, 0.09, 0.08)
  setTimeout(() => out.disconnect(), 900)
}
