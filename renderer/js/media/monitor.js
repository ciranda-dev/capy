// "Hear my mic": Settings → Audio & video plays the microphone back through the chosen speaker, as it is, so you
// hear what the people in your calls hear. It opens its own capture worklet on the mic's stream, separate from the
// meter mic.js reads and from a call's sender; only while the tab shows it (stop() closes it all).
import { useSpeaker } from './devices.js'

const RATE = 48000
const PREBUFFER = 0.08 // s of audio scheduled ahead before the voice is played

// startMonitor(stream, { playing }) → { setPlaying(on), stop() }
export async function startMonitor(stream, { playing = false } = {}) {
  const context = new window.AudioContext({ sampleRate: RATE })
  await context.audioWorklet.addModule(new URL('./worklets/capture.js', import.meta.url))
  const capture = new window.AudioWorkletNode(context, 'capy-capture')
  context.createMediaStreamSource(stream).connect(capture)
  capture.connect(context.destination) // keeps the graph running; the worklet outputs silence
  const playback = context.createGain()
  playback.connect(context.destination)
  useSpeaker(context)

  let hear = playing
  let playAt = 0
  let closed = false

  // The frames played in order, a little ahead so the next one is always there
  function play(pcm) {
    const buffer = context.createBuffer(1, pcm.length, RATE)
    buffer.copyToChannel(pcm, 0)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(playback)
    playAt = Math.max(playAt, context.currentTime + PREBUFFER)
    source.start(playAt)
    playAt += pcm.length / RATE
  }

  capture.port.onmessage = ({ data }) => {
    if (closed || !hear) return
    play(data)
  }

  return {
    setPlaying(on) {
      hear = on
      if (on) playAt = 0 // start afresh, without what was scheduled before
    },
    stop() {
      if (closed) return
      closed = true
      capture.port.onmessage = null
      context.close()
    }
  }
}
