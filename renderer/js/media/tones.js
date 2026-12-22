import { useSpeaker } from './devices.js'
import { report } from '../safe.js'

let context = null

function audio() {
  if (!context) {
    context = new window.AudioContext()
    useSpeaker(context)
  }
  if (context.state === 'suspended') context.resume().catch(() => {})
  return context
}

export function applySpeaker() {
  if (context) return useSpeaker(context)
}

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
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.03)
    setTimeout(() => out.disconnect(), 300)
  }
}

export function ringback() {
  return loop((out, at) => hum(out, at, [440, 480], 1.1, 0.05), 3)
}

export function ringtone() {
  return loop((out, at) => {
    const notes = [659.25, 830.61, 987.77, 1318.51]
    notes.forEach((freq, i) => note(out, at + i * 0.11, freq, 0.9, 0.11))
    notes.slice(1).forEach((freq, i) => note(out, at + 0.62 + i * 0.11, freq, 0.9, 0.08))
  }, 2.4)
}

export function chime(kind) {
  const ctx = audio()
  const out = ctx.createGain()
  out.connect(ctx.destination)
  const at = ctx.currentTime + 0.02
  if (kind === 'ask') {
    note(out, at, 392.0, 0.3, 0.05)
    note(out, at + 0.09, 523.25, 0.36, 0.05)
    setTimeout(() => out.disconnect(), 900)
    return
  }
  if (kind === 'mute' || kind === 'unmute') {
    note(out, at, kind === 'mute' ? 440 : 660, 0.12, 0.06)
    setTimeout(() => out.disconnect(), 400)
    return
  }
  if (kind === 'record') {
    note(out, at, 659.25, 0.4, 0.08)
    note(out, at + 0.16, 659.25, 0.4, 0.08)
    note(out, at + 0.32, 880, 0.5, 0.08)
    setTimeout(() => out.disconnect(), 1200)
    return
  }
  const [first, second] = kind === 'join' ? [523.25, 783.99] : [783.99, 523.25]
  note(out, at, first, 0.5, 0.08)
  note(out, at + 0.12, second, 0.6, 0.08)
  setTimeout(() => out.disconnect(), 1200)
}

export function handUp() {
  const ctx = audio()
  const out = ctx.createGain()
  out.connect(ctx.destination)
  const at = ctx.currentTime + 0.02
  note(out, at, 1046.5, 0.45, 0.09)
  note(out, at + 0.1, 1318.51, 0.6, 0.09)
  setTimeout(() => out.disconnect(), 1200)
}

export function chirp() {
  const ctx = audio()
  const out = ctx.createGain()
  out.connect(ctx.destination)
  const at = ctx.currentTime + 0.02
  glide(out, at, 320, 760, 0.09, 0.14)
  glide(out, at + 0.13, 880, 1320, 0.07, 0.09)
  glide(out, at + 0.23, 980, 1560, 0.09, 0.08)
  setTimeout(() => out.disconnect(), 900)
}
