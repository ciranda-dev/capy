const RATE = 48000
const ms = (value) => (value * RATE) / 1000
const LEAST = ms(60)
const MOST = ms(200)
const STEP = ms(20)
const EASE = ms(10)
const TRIM = ms(20)
const SPAN = ms(140)
const GAP = ms(500)
const CALM = ms(10000)

class CapyPlayback extends globalThis.AudioWorkletProcessor {
  constructor() {
    super()
    this.queue = []
    this.offset = 0
    this.queued = 0
    this.playing = false
    this.prebuffer = LEAST
    this.clock = 0
    this.dryAt = null
    this.calmSince = 0
    this.port.onmessage = ({ data }) => this.push(data)
  }

  push(samples) {
    this.queue.push(samples)
    this.queued += samples.length
    if (this.queued <= this.prebuffer + SPAN) return
    while (this.queued > this.prebuffer + TRIM) {
      const dropped = this.queue.shift()
      this.queued -= dropped.length - this.offset
      this.offset = 0
    }
  }

  process(inputs, outputs) {
    const out = outputs[0][0]
    this.clock += out.length
    if (!this.playing && this.queued >= this.prebuffer) {
      if (this.dryAt !== null && this.clock - this.dryAt <= GAP + this.prebuffer) {
        this.prebuffer = Math.min(MOST, this.prebuffer + STEP)
      }
      this.dryAt = null
      this.playing = true
      this.calmSince = this.clock
    }
    if (!this.playing) return true
    if (this.clock - this.calmSince >= CALM) {
      this.prebuffer = Math.max(LEAST, this.prebuffer - EASE)
      this.calmSince = this.clock
    }
    let written = 0
    while (written < out.length && this.queue.length > 0) {
      const head = this.queue[0]
      const take = Math.min(out.length - written, head.length - this.offset)
      out.set(head.subarray(this.offset, this.offset + take), written)
      written += take
      this.offset += take
      this.queued -= take
      if (this.offset === head.length) {
        this.queue.shift()
        this.offset = 0
      }
    }
    if (written < out.length) {
      this.playing = false
      this.dryAt = this.clock
    }
    return true
  }
}

globalThis.registerProcessor('capy-playback', CapyPlayback)
