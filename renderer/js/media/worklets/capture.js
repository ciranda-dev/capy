// Runs on the audio thread: cuts the microphone into 20 ms pieces (960 samples at 48 kHz,
// one Opus frame each) and hands them to the page, which encodes them. Outputs silence.
const FRAME = 960

class CapyCapture extends globalThis.AudioWorkletProcessor {
  constructor() {
    super()
    this.frame = new Float32Array(FRAME)
    this.filled = 0
  }

  process(inputs) {
    const channel = inputs[0][0]
    if (!channel) return true // no input yet
    let read = 0
    while (read < channel.length) {
      const take = Math.min(FRAME - this.filled, channel.length - read)
      this.frame.set(channel.subarray(read, read + take), this.filled)
      this.filled += take
      read += take
      if (this.filled === FRAME) {
        this.port.postMessage(this.frame, [this.frame.buffer])
        this.frame = new Float32Array(FRAME)
        this.filled = 0
      }
    }
    return true
  }
}

globalThis.registerProcessor('capy-capture', CapyCapture)
