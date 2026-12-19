// Builds the e2e fixtures into e2e/.cache/ when they're missing: node e2e/fixtures/make.js
// [--force]. Nothing here is committed and nothing new is installed:
// - ana.wav, bruno.wav: macOS `say` (Samantha, Daniel), then `afconvert -f WAVE -d LEI16@48000`,
//   the format Chromium's fake microphone reads (--use-file-for-fake-audio-capture). Anywhere
//   else (Linux CI, which has no `say`) a tone in bursts with the same pauses stands in: a voice
//   to the voice detector, no words to the transcriber (toneWav below)
// - deck.pdf: eight pages written by hand (deckPdf below)
// - photo.png, photo.jpg, notes.pdf, clip.webm (and clip.mp4 when Chromium's MediaRecorder
//   writes MP4): drawn by Electron in an offscreen window (render.js)
// - capy.gif, dots.gif: animated GIFs from the small encoder below
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { dir, files, file } = require('./paths')

// Several sentences each, with pauses longer than the transcriber's 700 ms, enough for the
// voice detector, Whisper and the minutes (with action items)
const SPEECH = {
  ana: {
    voice: 'Samantha',
    text: [
      'Hi everyone, thanks for joining the release planning call.',
      'Today we need to decide when version two ships, and who builds each part.',
      'I think we should ship the beta on the first of December.',
      'Ana will write the release notes by Wednesday.',
      'Bruno, can you prepare the Linux build by Friday?',
      'Great. We also need to test the camera on Windows next week.'
    ]
  },
  bruno: {
    voice: 'Daniel',
    text: [
      'Thanks Ana, the plan sounds good to me.',
      'Yes, Bruno will prepare the Linux build by Friday.',
      'I will also fix the audio bug in the call screen before the beta.',
      'We decided to keep the old installer for the Mac until January.',
      'Let us meet again on Monday to check the progress.'
    ]
  }
}

const force = process.argv.includes('--force')
fs.mkdirSync(dir, { recursive: true })
const missing = (name) => force || !fs.existsSync(file(name))

for (const [name, { voice, text }] of Object.entries(SPEECH)) {
  if (!missing(name)) continue
  if (process.platform !== 'darwin') {
    fs.writeFileSync(file(name), toneWav(text.length, name === 'ana' ? 220 : 165))
    console.log('fixtures: made ' + files[name] + ' (a tone in bursts: no `say` here)')
    continue
  }
  const aiff = path.join(dir, name + '.aiff')
  const script = '[[slnc 600]] ' + text.join(' [[slnc 1400]] ') + ' [[slnc 1400]]'
  run('say', ['-v', voice, '-o', aiff, script])
  run('afconvert', ['-f', 'WAVE', '-d', 'LEI16@48000', aiff, file(name)])
  fs.rmSync(aiff, { force: true })
  console.log('fixtures: made ' + files[name])
}

if (missing('gif')) {
  fs.writeFileSync(file('gif'), gif(64, 64, 12, capyFrame))
  console.log('fixtures: made ' + files.gif)
}
if (missing('deck')) {
  fs.writeFileSync(file('deck'), deckPdf(8))
  console.log('fixtures: made ' + files.deck)
}
if (missing('gif2')) {
  fs.writeFileSync(file('gif2'), gif(48, 48, 8, dotsFrame))
  console.log('fixtures: made ' + files.gif2)
}

// The rest needs Chromium: one offscreen Electron run makes whatever is missing
const drawn = ['png', 'jpeg', 'pdf', 'webm'].filter(missing)
if (drawn.length) {
  const electron = path.join(__dirname, '..', '..', 'node_modules', '.bin', 'electron')
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  run(
    electron,
    [path.join(__dirname, 'render.js'), dir, ...drawn.map((n) => files[n]), files.mp4],
    { env }
  )
}

// A PDF of `pages` pages of 960 x 540 points (a slide), written by hand: page i is a colour of its
// own with "Page i of n" in white. No library: a catalog, a pages tree, one font, and per page one
// content stream. Chromium's PDF viewer draws it, so the presenting e2e can tell the pages apart by
// their colour
function deckPdf(pages) {
  const objects = []
  const add = (text) => objects.push(text)
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('') // the pages tree, once the pages are known
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')
  const kids = []
  for (let i = 1; i <= pages; i++) {
    const [r, g, b] = [(i * 37) % 100, (i * 71) % 100, (i * 53) % 100].map((n) => 0.15 + n / 160)
    const draw = `${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)} rg 0 0 960 540 re f 1 1 1 rg BT /F1 110 Tf 70 240 Td (Page ${i} of ${pages}) Tj ET`
    add(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Contents ${objects.length} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`
    )
    kids.push(`${objects.length} 0 R`)
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`
  let body = '%PDF-1.4\n'
  const at = []
  objects.forEach((object, i) => {
    at.push(body.length)
    body += `${i + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  body += at.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}

// A 48 kHz 16-bit mono WAV: `bursts` tones of 2.4 s at `hz` (with a slow wobble, as a voice
// rises and falls), each after 1.4 s of silence, as the spoken fixtures pause between sentences
function toneWav(bursts, hz) {
  const rate = 48000
  const quiet = Math.round(rate * 1.4)
  const loud = Math.round(rate * 2.4)
  const samples = bursts * (quiet + loud) + quiet
  const data = Buffer.alloc(samples * 2)
  for (let i = 0, n = 0; n < bursts; n++) {
    i += quiet
    for (let j = 0; j < loud; j++, i++) {
      const t = j / rate
      const f = hz * (1 + 0.08 * Math.sin(2 * Math.PI * 3 * t))
      const edge = Math.min(1, j / 960, (loud - j) / 960)
      data.writeInt16LE(Math.round(9000 * edge * Math.sin(2 * Math.PI * f * t)), i * 2)
    }
  }
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20) // PCM
  head.writeUInt16LE(1, 22) // mono
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

function run(command, args, opts = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...opts })
  if (result.status !== 0) {
    console.error(
      `fixtures: ${command} failed (${result.error ? result.error.message : result.status})`
    )
    process.exit(1)
  }
}

// A 16-colour animated GIF89a that loops forever. Each frame is `draw(frame, x, y)` → a palette
// index. The pixels go as LZW codes of 5 bits with a clear code every 14, so the code size never
// grows: uncompressed, but valid for every decoder, in a few lines
function gif(width, height, frames, draw) {
  const PALETTE = [
    [32, 80, 48],
    [120, 180, 90],
    [150, 100, 60],
    [110, 70, 40],
    [240, 230, 210],
    [20, 20, 20],
    [230, 120, 80],
    [90, 140, 220],
    [250, 210, 80],
    [200, 90, 160],
    [255, 255, 255],
    [60, 60, 60],
    [100, 200, 200],
    [180, 180, 180],
    [140, 40, 40],
    [0, 0, 0]
  ]
  const bytes = [...Buffer.from('GIF89a')]
  bytes.push(...u16(width), ...u16(height), 0xf3, 0, 0)
  for (const [r, g, b] of PALETTE) bytes.push(r, g, b)
  bytes.push(0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 0x03, 0x01, 0, 0, 0)
  for (let f = 0; f < frames; f++) {
    bytes.push(0x21, 0xf9, 0x04, 0x00, ...u16(10), 0, 0)
    bytes.push(0x2c, 0, 0, 0, 0, ...u16(width), ...u16(height), 0)
    const pixels = []
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) pixels.push(draw(f, x, y, frames))
    }
    const data = lzw(pixels)
    bytes.push(4)
    for (let i = 0; i < data.length; i += 255) {
      const block = data.slice(i, i + 255)
      bytes.push(block.length, ...block)
    }
    bytes.push(0)
  }
  bytes.push(0x3b)
  return Buffer.from(bytes)
}

function lzw(pixels) {
  const CLEAR = 16
  const END = 17
  const out = []
  let acc = 0
  let bits = 0
  const emit = (code) => {
    acc |= code << bits
    bits += 5
    while (bits >= 8) {
      out.push(acc & 0xff)
      acc >>= 8
      bits -= 8
    }
  }
  for (let i = 0; i < pixels.length; i++) {
    if (i % 14 === 0) emit(CLEAR)
    emit(pixels[i])
  }
  emit(END)
  if (bits > 0) out.push(acc & 0xff)
  return out
}

function u16(n) {
  return [n & 0xff, (n >> 8) & 0xff]
}

// A capybara-ish head walking across grass
function capyFrame(f, x, y, frames) {
  const cx = 12 + Math.round((f / frames) * 40)
  const cy = 34 + (f % 2)
  const dx = x - cx
  const dy = y - cy
  if (dx * dx + dy * dy * 1.6 < 150) {
    if ((dx - 5) ** 2 + (dy + 3) ** 2 < 4) return 5 // eye
    return y > cy + 4 ? 3 : 2
  }
  if ((x - cx + 6) ** 2 + (y - cy + 9) ** 2 < 9) return 3 // ear
  return y > 48 ? 1 : 12
}

// Eight dots going round
function dotsFrame(f, x, y, frames) {
  for (let i = 0; i < 8; i++) {
    const a = ((i + f) / 8) * Math.PI * 2
    const px = 24 + Math.cos(a) * 15
    const py = 24 + Math.sin(a) * 15
    if ((x - px) ** 2 + (y - py) ** 2 < 12) return i === 0 ? 6 : 8 + (i % 2)
  }
  return (x + y + f) % frames === 0 ? 13 : 4
}
