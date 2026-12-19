// Your voice as text: "each participant processes their own audio", so the transcript is labelled
// by speaker without guessing who spoke. Every utterance your voice detector finds (vad.js) is cut
// from the same 20 ms pieces the call sends, resampled to Whisper's 16 kHz and transcribed on this
// computer by the AI worker (ai.js). Utterances are transcribed one at a time, in order; one longer
// than MAX_MS is cut, Whisper hears 30 s at most. Pauses shorter than JOIN_MS don't end one:
// Whisper gets words wrong, or drops them, in pieces under a second. The detector only hears a
// sound louder than the room (a breath and typing too), so Whisper loads with a voice activity
// model of its own (the worker's lib/asr.js): a piece where nobody speaks comes back with no words
// and goes nowhere. With transcription off, the utterance still counts, as timing only, for
// insights.
import * as ai from '../ai.js'

const RATE = 48000
const FRAME_MS = 20
const PREROLL = 15 // pieces kept before the detector says "talking": its 60 ms attack and a breath
const TAIL = 10 // pieces of the detector's 300 ms hangover dropped at the end (100 ms kept)
const MIN_MS = 300 // shorter than this is a cough or a click, not an utterance
const MAX_MS = 25000
const JOIN_MS = 700 // a pause this short between two bits of talking keeps them one utterance

// createTranscriber({ clock, transcribing, onSegment, tag }) → { frame(samples), talking(on), stop() }
// clock() is ms since the call began; transcribing() says whether to make text; onSegment
// gets { startMs, endMs, text, lang } for each utterance, in order, and what tag() said when it
// ended (the call it was said in: its words can come back after that call is over and another
// began)
export function createTranscriber({ clock, transcribing, onSegment, tag = () => undefined }) {
  const preroll = []
  let utterance = null // { startMs, frames, off: null | { at, frame, timer } }
  let queue = Promise.resolve()
  let stopped = false

  function frame(samples) {
    if (stopped) return
    if (utterance) {
      utterance.frames.push(samples)
      if (!utterance.off && utterance.frames.length * FRAME_MS >= MAX_MS) {
        finish(clock(), 0) // a long one: what's here goes now, the rest follows
        utterance = { startMs: clock(), frames: [], off: null }
      }
      return
    }
    preroll.push(samples)
    if (preroll.length > PREROLL) preroll.shift()
  }

  function talking(on) {
    if (stopped) return
    if (on && utterance?.off) {
      clearTimeout(utterance.off.timer) // a short pause: the same utterance goes on
      utterance.off = null
    } else if (on && !utterance) {
      const frames = preroll.splice(0)
      utterance = { startMs: clock() - frames.length * FRAME_MS, frames, off: null }
    } else if (!on && utterance && !utterance.off) {
      // Ended, unless talking starts again within JOIN_MS. A timer, not counted pieces:
      // muting stops the pieces
      utterance.off = {
        at: clock(),
        frame: utterance.frames.length,
        timer: setTimeout(endAtPause, JOIN_MS)
      }
    }
  }

  // The pause lasted: the utterance ends where talking stopped, without the detector's
  // hangover or what came after it
  function endAtPause() {
    if (!utterance?.off) return
    const { at, frame: last } = utterance.off
    utterance.frames.length = Math.min(utterance.frames.length, last)
    finish(at - TAIL * FRAME_MS, TAIL)
  }

  // Ends the utterance at endMs, leaving out its last `drop` pieces (the hangover's silence)
  function finish(endMs, drop) {
    const { startMs, frames, off } = utterance
    if (off) clearTimeout(off.timer)
    utterance = null
    const kept = frames.slice(0, Math.max(0, frames.length - drop))
    const end = Math.max(startMs, endMs)
    if (end - startMs < MIN_MS || kept.length === 0) return
    const tagged = tag()
    queue = queue
      .then(() => send(startMs, end, kept, tagged))
      .catch((err) => {
        console.error('transcription:', err.message)
      })
  }

  async function send(startMs, endMs, frames, tagged) {
    let text = ''
    let lang = ''
    if (transcribing()) {
      // No model on this computer: no words, but the timing still counts for the insights. The same
      // when the audio can't be prepared (the resampler failed)
      const result = await toWhisper(frames)
        .then((pcm) => ai.transcribe(pcm))
        .catch((err) => {
          if (!err?.noModel) console.error('transcription:', err?.message)
          return null
        })
      if (result) {
        text = (result.text || '').trim()
        // the language picked in Settings, else the one the words were detected in, else none
        lang = result.language || result.detected || ''
        if (!text) return // Whisper heard no words: noise, not speech
      }
    }
    onSegment({ startMs: Math.round(startMs), endMs: Math.round(endMs), text, lang }, tagged)
  }

  return {
    frame,
    talking,
    // The call ended, or the mic went off: what's being said is finished, not lost
    stop() {
      if (utterance?.off) endAtPause()
      else if (utterance) finish(clock(), 0)
      stopped = true
      return queue
    }
  }
}

// 48 kHz Float32 pieces → 16 kHz Int16, resampled by the browser (a proper low-pass, unlike
// keeping every third sample)
async function toWhisper(frames) {
  const length = frames.reduce((sum, f) => sum + f.length, 0)
  const input = new Float32Array(length)
  let at = 0
  for (const f of frames) {
    input.set(f, at)
    at += f.length
  }
  const offline = new window.OfflineAudioContext(1, Math.ceil(length / 3), 16000)
  const buffer = offline.createBuffer(1, length, RATE)
  buffer.copyToChannel(input, 0)
  const source = offline.createBufferSource()
  source.buffer = buffer
  source.connect(offline.destination)
  source.start()
  const rendered = (await offline.startRendering()).getChannelData(0)
  const pcm = new Int16Array(rendered.length)
  for (let i = 0; i < rendered.length; i++) {
    const s = Math.max(-1, Math.min(1, rendered[i]))
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return pcm
}
