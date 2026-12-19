// Runs on the audio thread: plays one person's decoded voice from a small queue, the jitter buffer. Frames arrive
// unevenly over the network, so playback starts once `prebuffer` is queued and starts over that way after running dry.
// A queue past `prebuffer` + SPAN (a burst after a stall) drops its oldest audio back down to `prebuffer` + TRIM, so
// the call doesn't stay behind.
// The buffer follows the link. Running dry and refilled within GAP (their voice was still coming, only late) makes it
// STEP longer, up to MOST; every CALM of playing without running dry makes it EASE shorter again, down to LEAST. A
// longer silence (a mute, someone who stopped sending) changes nothing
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
    this.queue = [] // Float32Arrays of decoded samples
    this.offset = 0 // read position in queue[0]
    this.queued = 0 // samples waiting
    this.playing = false
    this.prebuffer = LEAST // samples queued before playing starts
    this.clock = 0 // samples this node has played or waited, its own time
    this.dryAt = null // when it last ran dry, on that clock
    this.calmSince = 0 // since when it has played without running dry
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
      // Refilled soon after running dry: the voice came late, so wait for more of it next time
      if (this.dryAt !== null && this.clock - this.dryAt <= GAP + this.prebuffer) {
        this.prebuffer = Math.min(MOST, this.prebuffer + STEP)
      }
      this.dryAt = null
      this.playing = true
      this.calmSince = this.clock
    }
    if (!this.playing) return true // silence while it fills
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
      this.playing = false // ran dry: fill up again first
      this.dryAt = this.clock
    }
    return true
  }
}

globalThis.registerProcessor('capy-playback', CapyPlayback)
