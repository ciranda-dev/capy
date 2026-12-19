// Work and calls stickers: the things said in a room at work, and in a call whose
// microphone is off. Each word is what the message carries, so an older app reads it.
import { capy, SMILE, sparkle } from '../capy-art.js'
import { CLOCK, FLAT, LENS, MIC, OPEN, QUESTION, ROCKET, SOUND, SPEED, tear } from './parts.js'

export const NAME = 'Work and calls'

export const STICKERS = [
  { label: "you're on mute", svg: capy('open', FLAT + MIC) },
  { label: 'can you hear me?', svg: capy('open', FLAT + SOUND + QUESTION) },
  { label: 'ship it', svg: capy('happy', SMILE + ROCKET + sparkle(4.8, 5.2, 1.7)) },
  { label: 'deadline', svg: capy('shock', OPEN + CLOCK + tear(23.4, 18.6, 1.2)) },
  { label: 'brb', svg: capy('open', SMILE + CLOCK) },
  { label: 'review please', svg: capy('half', FLAT + LENS) },
  { label: 'deploying', svg: capy('half', FLAT + ROCKET + SPEED) },
  { label: 'standup in 5', svg: capy('open', FLAT + CLOCK) }
]
