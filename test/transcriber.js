const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/media/transcriber.js (phase 4.2): your utterances become the call's transcript, one
// at a time, in order. The last one is finished when you leave, and its words come back from the
// AI worker after that: they belong to the call they were said in, never to the next call in the
// room, which can begin before Whisper is done. The module is an ES module, so it is read and
// evaluated here with the AI worker and the window's audio standing in

const ROOT = path.join(__dirname, '..')

function transcriberWith(ai) {
  const source = fs
    .readFileSync(path.join(ROOT, 'renderer/js/media/transcriber.js'), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export /gm, '')
  return new Function('ai', 'window', source + '\nreturn createTranscriber')(ai, {
    OfflineAudioContext
  })
}

// The browser's resampler, as much of it as the transcriber uses
class OfflineAudioContext {
  constructor(channels, length) {
    this.length = length
    this.destination = {}
  }

  createBuffer() {
    return { copyToChannel() {} }
  }

  createBufferSource() {
    return { connect() {}, start() {} }
  }

  startRendering() {
    return Promise.resolve({ getChannelData: () => new Float32Array(this.length) })
  }
}

// Half a second of talking, ended by leaving the call
function speak(transcriber, clock) {
  transcriber.talking(true)
  for (let i = 0; i < 25; i++) {
    transcriber.frame(new Float32Array(960))
    clock.now += 20
  }
  return transcriber.stop()
}

test('should give the last words of a call to that call, when they come back after the next one began', async (t) => {
  let answer = null
  const ai = {
    transcribe: () =>
      new Promise((resolve) => {
        answer = resolve
      })
  }
  const createTranscriber = transcriberWith(ai)
  const clock = { now: 1000 }
  let call = 'call-a'
  const segments = []
  const transcriber = createTranscriber({
    clock: () => clock.now,
    transcribing: () => true,
    tag: () => call,
    onSegment: (segment, saidIn) => segments.push({ ...segment, saidIn })
  })
  const done = speak(transcriber, clock)
  call = 'call-b' // you left, and the next call in the room began
  await new Promise((resolve) => setTimeout(resolve, 10))
  t.ok(answer, 'Whisper is at work on them')
  answer({ text: ' Anna will write the release notes. ', language: 'en' })
  await done
  t.is(segments.length, 1)
  t.is(segments[0].saidIn, 'call-a', 'the call they were said in')
  t.is(segments[0].text, 'Anna will write the release notes.')
  t.is(segments[0].startMs, 1000)
  t.is(segments[0].endMs, 1500)
})

test('should still say when you spoke with no words, and with no tag at all', async (t) => {
  const createTranscriber = transcriberWith({ transcribe: () => t.fail('no words asked for') })
  const clock = { now: 0 }
  const segments = []
  const transcriber = createTranscriber({
    clock: () => clock.now,
    transcribing: () => false,
    onSegment: (segment, saidIn) => segments.push({ ...segment, saidIn })
  })
  await speak(transcriber, clock)
  t.alike(segments, [{ startMs: 0, endMs: 500, text: '', lang: '', saidIn: undefined }])
})
