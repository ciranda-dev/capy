import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { openMicStream } from '../../media/devices.js'
import { levelOf } from '../../media/mic.js'
import { h } from './dom.js'
import { sendClip } from './clips.js'

export const MIME = 'audio/webm;codecs=opus'
const PIECE_MS = 1000
export const MAX_MS = 5 * 60 * 1000
export const GRACE_MS = 2000
const NEAR_MS = 30 * 1000
const MIN_MS = 600
const HOLD_MS = 350
const SLIDE_PX = 80
const SAMPLE_MS = 50
export const BARS = 48
const LIVE_BARS = 160

let ui = null
let rec = null
let review = null
let stopping = false
let opening = null
let discards = 0

export function mountVoiceRecorder(host, { onChange }) {
  const cancel = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--round btn--quiet voice-rec__cancel',
      'aria-label': t('Delete recording'),
      title: t('Delete recording (Esc)')
    },
    icon('trash')
  )
  const dot = h('span', { class: 'voice-rec__dot', 'aria-hidden': 'true' })
  const play = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--primary btn--icon btn--round voice-rec__play',
      'aria-label': t('Play recording')
    },
    icon('play')
  )
  const lead = h('span', { class: 'voice-rec__lead' }, dot, play)
  const time = h('span', { class: 'voice-rec__time mono' }, '0:00')
  const live = h('div', { class: 'voice-rec__live', 'aria-hidden': 'true' })
  for (let i = 0; i < LIVE_BARS; i++) live.append(h('i'))
  const wave = h('div', {
    class: 'voice-rec__wave',
    role: 'slider',
    tabindex: '0',
    'aria-label': t('Recording position'),
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': '0'
  })
  for (let i = 0; i < BARS; i++) wave.append(h('i'))
  const noteText = h('span', { class: 'voice-rec__note', 'aria-hidden': 'true' })
  const note = {
    element: noteText,
    show: (text) => {
      noteText.textContent = text
      noteText.hidden = !text
    }
  }
  note.show('')
  const status = h('span', { class: 'voice-rec__status', 'aria-live': 'polite' })
  host.replaceChildren(cancel, lead, time, live, wave, noteText, status)
  host.classList.add('voice-rec')
  host.hidden = true
  cancel.addEventListener('click', () => discardVoice())
  play.addEventListener('click', () => togglePlay())
  seekableReview(wave)
  ui = { host, time, live, wave, play, note, status, onChange }
}

export function voiceState() {
  return rec || stopping || opening ? 'recording' : review ? 'review' : 'idle'
}

export function isRecording() {
  return voiceState() !== 'idle'
}

export async function startRecording(room, { held = false } = {}) {
  if (rec || stopping || review || opening || !ui) return false
  const mine = {}
  opening = mine
  const asOf = discards
  let stream
  try {
    stream = await openMicStream()
  } catch (err) {
    if (opening === mine) opening = null
    if (discards !== asOf) return false
    ui.onChange('idle')
    throw err
  }
  if (opening === mine) opening = null
  if (discards !== asOf) {
    for (const track of stream.getTracks()) track.stop()
    return false
  }
  const recorder = new window.MediaRecorder(stream, { mimeType: MIME, audioBitsPerSecond: 48000 })
  const chunks = []
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data)
  }
  const context = new window.AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 1024
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Float32Array(analyser.fftSize)
  rec = {
    roomId: room.id,
    stream,
    recorder,
    chunks,
    context,
    levels: [],
    started: performance.now(),
    held
  }
  recorder.start(PIECE_MS)
  rec.timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples)
    rec.levels.push(levelOf(samples))
    drawRecording()
    if (performance.now() - rec.started >= MAX_MS) stopRecording({ reached: true })
  }, SAMPLE_MS)
  setMode('recording')
  ui.status.textContent = t('Recording')
  drawRecording()
  ui.onChange('recording')
  return true
}

function setMode(mode) {
  ui.host.hidden = mode === 'idle'
  ui.host.classList.toggle('is-recording', mode === 'recording')
  ui.host.classList.toggle('is-review', mode === 'review')
}

function drawRecording() {
  const elapsed = performance.now() - rec.started
  ui.time.textContent = clock(elapsed)
  const recent = rec.levels.slice(-LIVE_BARS)
  const bars = ui.live.children
  for (let i = 0; i < LIVE_BARS; i++) {
    const level = recent[i - (LIVE_BARS - recent.length)] ?? 0
    bars[i].style.setProperty('--bar', String(Math.max(0.08, level)))
  }
  const left = MAX_MS - elapsed
  ui.note.show(
    left <= NEAR_MS
      ? t('{time} left', { time: clock(left) })
      : rec.held
        ? t('Slide away to cancel')
        : ''
  )
}

export function discardVoice() {
  discards++
  opening = null
  if (rec) {
    const old = rec
    rec = null
    clearInterval(old.timer)
    old.recorder.ondataavailable = null
    if (old.recorder.state !== 'inactive') old.recorder.stop()
    release(old)
  }
  if (review) closeReview()
  done()
}

export async function stopRecording({ reached = false } = {}) {
  if (!rec) return
  const old = rec
  rec = null
  stopping = true
  const asOf = discards
  clearInterval(old.timer)
  const measured = Math.round(performance.now() - old.started)
  let buffer = null
  try {
    await new Promise((resolve) => {
      old.recorder.addEventListener('stop', resolve, { once: true })
      if (old.recorder.state !== 'inactive') old.recorder.stop()
      else resolve()
    })
    release(old)
    if (measured >= MIN_MS && old.chunks.length > 0) buffer = await decodeOf(old.chunks)
  } finally {
    stopping = false
  }
  if (discards !== asOf) return
  if (measured < MIN_MS || old.chunks.length === 0) {
    done()
    return
  }
  review = {
    roomId: old.roomId,
    chunks: old.chunks,
    meta: metaOf(buffer, measured),
    buffer,
    reached,
    context: null,
    source: null,
    offset: 0,
    startedAt: 0,
    playing: false,
    frame: 0,
    audio: null
  }
  setMode('review')
  drawReview()
  ui.status.textContent = reached
    ? t('Voice messages are up to 5 minutes')
    : t('Recorded {time}', { time: clock(review.meta.duration) })
  ui.onChange('review')
  ui.play.focus()
}

export async function sendReview() {
  if (!review) return
  const { roomId, chunks, meta } = review
  closeReview()
  done()
  try {
    await sendClip(roomId, chunks, { kind: 'voice', meta })
  } catch (err) {
    console.error('voice message:', err.message)
  }
}

function release(old) {
  for (const track of old.stream.getTracks()) track.stop()
  old.context.close()
}

function done() {
  setMode('idle')
  ui.onChange('idle')
}

function closeReview() {
  pausePlay()
  review.context?.close()
  if (review.audio) {
    review.audio.pause()
    URL.revokeObjectURL(review.audio.src)
  }
  review = null
}

export function reviewKey(event) {
  if (!review) return false
  if (event.key === ' ' && event.target !== ui.wave) togglePlay()
  else if (event.key === 'Enter') sendReview()
  else if (event.key === 'Escape') discardVoice()
  else return false
  event.preventDefault()
  event.stopPropagation()
  return true
}

function drawReview() {
  const { meta } = review
  ui.time.textContent = clock(review.playing ? positionOf() * 1000 : meta.duration)
  const plain = meta.waveform.length === 0
  ui.wave.classList.toggle('is-plain', plain)
  const fraction = meta.duration ? Math.min(1, (positionOf() * 1000) / meta.duration) : 0
  const bars = ui.wave.children
  for (let i = 0; i < BARS; i++) {
    const height = plain ? 0 : meta.waveform[Math.floor((i * meta.waveform.length) / BARS)]
    bars[i].style.setProperty('--bar', String(height / 100))
    bars[i].classList.toggle('is-played', i < Math.round(fraction * BARS))
  }
  ui.wave.style.setProperty('--played', String(fraction))
  ui.wave.setAttribute('aria-valuenow', String(Math.round(fraction * 100)))
  ui.note.show(review.reached ? t('Voice messages are up to 5 minutes') : '')
  ui.play.replaceChildren(review.playing ? icon('pause') : icon('play'))
  ui.play.setAttribute('aria-label', review.playing ? t('Pause recording') : t('Play recording'))
}

function positionOf() {
  if (!review.playing) return review.offset
  if (review.audio) return review.audio.currentTime
  return Math.min(review.buffer.duration, review.context.currentTime - review.startedAt)
}

function togglePlay() {
  if (!review) return
  if (review.playing) pausePlay()
  else startPlay()
  drawReview()
}

function startPlay() {
  const length = review.meta.duration / 1000
  if (review.offset >= length - 0.05) review.offset = 0
  review.playing = true
  if (!review.buffer) {
    review.audio ||= new window.Audio(URL.createObjectURL(new Blob(review.chunks, { type: MIME })))
    review.audio.currentTime = review.offset
    review.audio.onended = () => ended()
    review.audio.play().catch(() => ended())
  } else {
    review.context ||= new window.AudioContext()
    const source = review.context.createBufferSource()
    source.buffer = review.buffer
    source.connect(review.context.destination)
    source.onended = () => {
      if (review?.source === source) ended()
    }
    review.startedAt = review.context.currentTime - review.offset
    source.start(0, review.offset)
    review.source = source
  }
  const tick = () => {
    if (!review?.playing) return
    drawReview()
    review.frame = requestAnimationFrame(tick)
  }
  review.frame = requestAnimationFrame(tick)
}

function pausePlay() {
  if (!review?.playing) return
  review.offset = positionOf()
  review.playing = false
  cancelAnimationFrame(review.frame)
  if (review.audio) review.audio.pause()
  const source = review.source
  review.source = null
  source?.stop()
}

function ended() {
  if (!review) return
  pausePlay()
  review.offset = 0
  drawReview()
}

function seekTo(fraction) {
  if (!review) return
  const length = review.meta.duration / 1000
  const playing = review.playing
  pausePlay()
  review.offset = Math.max(0, Math.min(1, fraction)) * length
  if (playing) startPlay()
  drawReview()
}

function seekableReview(wave) {
  const fractionAt = (event) => {
    const box = wave.getBoundingClientRect()
    return (event.clientX - box.left) / box.width
  }
  wave.addEventListener('pointerdown', (event) => {
    if (!review) return
    wave.setPointerCapture(event.pointerId)
    seekTo(fractionAt(event))
    const move = (next) => seekTo(fractionAt(next))
    const up = () => {
      wave.removeEventListener('pointermove', move)
      wave.removeEventListener('pointerup', up)
    }
    wave.addEventListener('pointermove', move)
    wave.addEventListener('pointerup', up)
  })
  wave.addEventListener('keydown', (event) => {
    if (!review) return
    const length = review.meta.duration / 1000 || 1
    const now = positionOf() / length
    if (event.key === 'ArrowRight') seekTo(now + 0.05)
    else if (event.key === 'ArrowLeft') seekTo(now - 0.05)
    else if (event.key === ' ') togglePlay()
    else return
    event.preventDefault()
    event.stopPropagation()
  })
}

export function bindMicHold(button, { allowed, room, failed }) {
  let press = null
  let swallow = false

  button.addEventListener('click', (event) => {
    if (!swallow) return
    swallow = false
    event.preventDefault()
    event.stopImmediatePropagation()
  })
  button.addEventListener('contextmenu', (event) => event.preventDefault())
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary || press || !allowed()) return
    const target = room()
    if (!target) return
    event.preventDefault()
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: 0, started: null }
    try {
      button.setPointerCapture(event.pointerId)
    } catch {}
    press.timer = setTimeout(() => held(), HOLD_MS)
    press.started = startRecording(target, { held: false }).catch((err) => {
      end()
      failed(err)
    })
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
  })
  button.addEventListener('pointermove', (event) => {
    if (!press || event.pointerId !== press.id || !rec?.held) return
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLIDE_PX) {
      discardVoice()
      end()
    }
  })
  button.addEventListener('pointerup', async (event) => {
    if (!press || event.pointerId !== press.id) return
    swallow = true
    setTimeout(() => (swallow = false))
    const wasHeld = !!rec?.held
    const started = press.started
    end()
    await started
    if (wasHeld && rec) stopRecording()
  })
  for (const type of ['pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, (event) => {
      if (!press || event.pointerId !== press.id) return
      if (rec?.held) discardVoice()
      end()
    })
  }

  async function held() {
    if (!press) return
    await press.started
    if (!press || !rec) return
    rec.held = true
    ui.host.classList.add('is-held')
    drawRecording()
  }

  function end() {
    if (press) clearTimeout(press.timer)
    press = null
    ui?.host.classList.remove('is-held')
    document.removeEventListener('keydown', onKey, true)
    window.removeEventListener('blur', onBlur)
  }

  function onKey(event) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    discardVoice()
    end()
  }

  function onBlur() {
    if (rec?.held) discardVoice()
    end()
  }
}

export async function decodeOf(chunks) {
  try {
    const context = new window.AudioContext()
    const decoded = await context.decodeAudioData(await new Blob(chunks).arrayBuffer())
    context.close()
    return decoded
  } catch {
    return null
  }
}

// length from the decoded audio, since Chromium slows timers in a window in the back
export function metaOf(decoded, measured) {
  const limit = MAX_MS + GRACE_MS
  if (!decoded) return { duration: Math.min(measured, limit), waveform: [] }
  const samples = decoded.getChannelData(0)
  const levels = []
  for (let i = 0; i < BARS; i++) {
    const from = Math.floor((i * samples.length) / BARS)
    const to = Math.max(from + 1, Math.floor(((i + 1) * samples.length) / BARS))
    levels.push(levelOf(samples.subarray(from, to)))
  }
  const peak = Math.max(...levels, 0.05)
  return {
    duration: Math.min(Math.round(decoded.duration * 1000), limit),
    waveform: levels.map((level) => Math.max(4, Math.min(100, Math.round((level / peak) * 100))))
  }
}

export function clock(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
