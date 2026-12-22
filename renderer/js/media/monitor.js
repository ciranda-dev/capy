import { useSpeaker } from './devices.js'
import { connectDenoised } from './denoise.js'

const RATE = 48000
const PREBUFFER = 0.08

export async function startMonitor(stream, { playing = false } = {}) {
  const context = new window.AudioContext({ sampleRate: RATE })
  await context.audioWorklet.addModule(new URL('./worklets/capture.js', import.meta.url))
  const capture = new window.AudioWorkletNode(context, 'capy-capture')
  await connectDenoised(context, context.createMediaStreamSource(stream), capture)
  capture.connect(context.destination)
  const playback = context.createGain()
  playback.connect(context.destination)
  useSpeaker(context)

  let hear = playing
  let playAt = 0
  let closed = false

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
      if (on) playAt = 0
    },
    stop() {
      if (closed) return
      closed = true
      capture.port.onmessage = null
      context.close()
    }
  }
}
