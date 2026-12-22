const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'read-aloud-plan.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
const names = [...SOURCE.matchAll(/^(?:function|const) (\w+)/gm)].map((m) => m[1])
const plan = new Function(SOURCE + `\nreturn { ${names.join(', ')} }`)()

test('should step through the speeds and start over', (t) => {
  t.is(plan.speedOf(1.5), 1.5)
  t.is(plan.speedOf(3), 1, 'a speed Capy does not offer reads at 1×')
  t.is(plan.speedOf('2'), 1)
  t.is(plan.nextSpeed(1), 1.25)
  t.is(plan.nextSpeed(2), 0.75)
  t.is(plan.nextSpeed(undefined), 1.25)
})

test('should keep a voice for each of the app languages', (t) => {
  t.alike(plan.voicesOf({ pt: 'M1', ar: 'X9', fr: 'F2' }), {
    en: 'F1',
    pt: 'M1',
    es: 'F1',
    ar: 'F1'
  })
  t.alike(plan.voicesOf(null), { en: 'F1', pt: 'F1', es: 'F1', ar: 'F1' })
})

test('should offer reading aloud only with the voice here and room for it', (t) => {
  t.ok(plan.offered({ cached: true, fit: { verdict: 'fits' } }))
  t.ok(plan.offered({ cached: true, fit: null }), 'no answer from QVAC is no reason to hide it')
  t.absent(plan.offered({ cached: true, fit: { verdict: 'too-large' } }))
  t.absent(plan.offered({ cached: false, fit: { verdict: 'fits' } }))
  t.absent(plan.offered(null))
})

test('should wrap 16-bit mono samples in a WAV header', (t) => {
  const pcm = new Uint8Array([1, 0, 255, 255])
  const wav = plan.wavOf(pcm, 44100)
  const view = new DataView(wav.buffer)
  const text = (at) => String.fromCharCode(...wav.subarray(at, at + 4))
  t.is(wav.length, 48)
  t.is(text(0), 'RIFF')
  t.is(view.getUint32(4, true), 40)
  t.is(text(8), 'WAVE')
  t.is(view.getUint16(22, true), 1, 'mono')
  t.is(view.getUint32(24, true), 44100)
  t.is(view.getUint32(28, true), 88200)
  t.is(view.getUint16(34, true), 16)
  t.is(text(36), 'data')
  t.is(view.getUint32(40, true), 4)
  t.alike([...wav.subarray(44)], [1, 0, 255, 255])
})
