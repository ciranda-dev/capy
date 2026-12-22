// short pauses don't end an utterance: Whisper gets words wrong or drops them in pieces under a second
import * as ai from '../ai.js'

const RATE = 48000
const FRAME_MS = 20
const PREROLL = 15
const TAIL = 10
const MIN_MS = 300
const MAX_MS = 25000
const JOIN_MS = 700

export function createTranscriber({
  clock,
  transcribing,
  onSegment,
  tag = () => undefined,
  terms = () => []
}) {
  const preroll = []
  let utterance = null
  let queue = Promise.resolve()
  let stopped = false

  function frame(samples) {
    if (stopped) return
    if (utterance) {
      utterance.frames.push(samples)
      if (!utterance.off && utterance.frames.length * FRAME_MS >= MAX_MS) {
        finish(clock(), 0)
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
      clearTimeout(utterance.off.timer)
      utterance.off = null
    } else if (on && !utterance) {
      const frames = preroll.splice(0)
      utterance = { startMs: clock() - frames.length * FRAME_MS, frames, off: null }
    } else if (!on && utterance && !utterance.off) {
      utterance.off = {
        at: clock(),
        frame: utterance.frames.length,
        timer: setTimeout(endAtPause, JOIN_MS)
      }
    }
  }

  function endAtPause() {
    if (!utterance?.off) return
    const { at, frame: last } = utterance.off
    utterance.frames.length = Math.min(utterance.frames.length, last)
    finish(at - TAIL * FRAME_MS, TAIL)
  }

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
      const result = await toWhisper(frames)
        .then((pcm) => ai.transcribe(pcm, { terms: terms() }))
        .catch((err) => {
          if (!err?.noModel) console.error('transcription:', err?.message)
          return null
        })
      if (result) {
        text = (result.text || '').trim()
        lang = result.language || result.detected || ''
        if (!text) return
      }
    }
    onSegment({ startMs: Math.round(startMs), endMs: Math.round(endMs), text, lang }, tagged)
  }

  return {
    frame,
    talking,
    stop() {
      if (utterance?.off) endAtPause()
      else if (utterance) finish(clock(), 0)
      stopped = true
      return queue
    }
  }
}

export async function toWhisper(frames) {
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
