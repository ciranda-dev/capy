// Voice messages in the bubble: played once every piece is on this device, with seeking and
// speed, one at a time, and transcribed on this computer (ai.js).
import * as bus from '../../bus.js'
import * as ai from '../../ai.js'
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
// still loaded here, so every module loads in the order it did
import '../../media/devices.js'
import '../../media/mic.js'
import { h } from './dom.js'
// still loaded here, so every module loads in the order it did
import './clips.js'
import {
  download,
  drawLine,
  retry,
  rewatch,
  statusLine,
  unwatch,
  watchOnScreen
} from './incoming.js'
import { BARS, GRACE_MS, MAX_MS, MIME, clock, discardVoice } from './voice-record.js'

const SPEEDS = [1, 1.5, 2]
const WHISPER_RATE = 16000
const WHISPER_PIECE_S = 25 // Whisper hears 30 s at a time

const players = new Map() // clip id -> player, the same element across redraws
const transcripts = new Map() // clip id -> text, for this session
let playing = null // the one player playing now

export function voicePlayer(roomId, message, author = '') {
  let player = players.get(message.id)
  if (player) {
    if (author !== player.author) {
      player.author = author
      drawStatus(player)
    }
    return player.element
  }
  const play = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--primary btn--icon btn--round voice__play',
      'aria-label': t('Play voice message')
    },
    icon('play')
  )
  const wave = h('div', {
    class: 'voice__wave',
    role: 'slider',
    tabindex: '0',
    'aria-label': t('Voice message position'),
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': '0'
  })
  for (let i = 0; i < BARS; i++) wave.append(h('i'))
  const time = h('span', { class: 'voice__time mono' }, '0:00')
  const speed = h(
    'button',
    {
      type: 'button',
      class: 'chip chip--btn voice__speed mono',
      'aria-label': t('Playback speed')
    },
    '1×'
  )
  const transcribe = h(
    'button',
    { type: 'button', class: 'chip chip--btn voice__transcribe' },
    t('Transcribe')
  )
  const text = h('p', { class: 'voice__text', hidden: true })
  const line = statusLine({
    compact: true,
    onRetry: () => again(players.get(message.id)),
    onDownload: () => download(roomId, message.id)
  })
  const element = h(
    'div',
    { class: 'voice', dataset: { voice: message.id } },
    play,
    h(
      'div',
      { class: 'voice__body' },
      wave,
      h('div', { class: 'voice__meta' }, time, speed, transcribe),
      line.element
    ),
    text
  )
  player = {
    roomId,
    clipId: message.id,
    element,
    play,
    wave,
    time,
    speed,
    transcribe,
    text,
    links: [],
    done: false,
    known: false,
    author,
    status: null, // what the worker measured of its pieces: { state, bytes, size, sources }
    line,
    reason: '', // the words the line says, which Play waits for
    meta: null,
    refused: null, // 'long' or 'big': no device takes it
    manual: false, // it waits for its Download
    audio: null, // made on the first play
    loading: null,
    position: 0, // 0 to 1, where playing starts (a seek before loading)
    rate: 1,
    frame: 0
  }
  players.set(message.id, player)

  play.addEventListener('click', () => toggle(player))
  speed.addEventListener('click', () => {
    player.rate = SPEEDS[(SPEEDS.indexOf(player.rate) + 1) % SPEEDS.length]
    speed.textContent = player.rate + '×'
    if (player.audio) player.audio.playbackRate = player.rate
  })
  transcribe.addEventListener('click', () => {
    if (player.text.dataset.state === 'done') toggleText(player)
    else transcribeIt(player)
  })
  seekable(player)
  if (transcripts.has(message.id)) showText(player, transcripts.get(message.id), false, false)
  draw(player)
  bus.send('get-clip', { roomId, clipId: message.id })
  watchOnScreen(element, roomId, message.id)
  return element
}

// The worker's measure of the pieces (the same 'file-progress' that photos get)
bus.on('file-progress', ({ roomId, messageId, ...status }) => {
  const player = players.get(messageId)
  if (!player || player.roomId !== roomId) return
  player.status = status
  drawStatus(player)
})

// Download automatically changed: asked again once app.js has told the worker, after this key's
// own listeners ran
settings.onChange('downloads', () =>
  setTimeout(() => {
    for (const player of players.values()) {
      if (player.refused) continue
      bus.send('get-clip', { roomId: player.roomId, clipId: player.clipId })
      rewatch(player.element)
    }
  })
)

function again(player) {
  player.status = player.status && { ...player.status, state: 'waiting' }
  drawStatus(player)
  retry(player.roomId, player.clipId)
}

function drawStatus(player) {
  // one no device takes says why, whatever was measured
  const state = player.refused ? 'refused' : player.status?.state
  player.element.setAttribute(
    'aria-busy',
    state === 'downloading' || state === 'waiting' || state === 'locked' ? 'true' : 'false'
  )
  player.reason = drawLine(player.line, {
    state,
    status: player.status,
    what: t('Voice message'),
    refused: player.refused
  })
  draw(player)
}

// The worker's answer to get-clip, and each change until it ends; chat.js passes on every 'clip',
// most of them video messages'
export function voiceUpdate({
  clipId,
  fragments = [],
  done = false,
  meta = null,
  manual,
  refused
}) {
  const player = players.get(clipId)
  if (!player) return
  for (const { fragIdx, link } of fragments) player.links[fragIdx] = link
  const ended = done && !player.done
  player.done = done
  player.known = true
  player.manual = !!manual
  if (refused) player.refused = refused
  if (meta) player.meta = meta
  if (ended) rewatch(player.element) // it had no pieces to measure until it ended
  drawStatus(player)
}

// Logged out
export function resetVoice() {
  discardVoice()
  if (playing) pause(playing)
  for (const player of players.values()) {
    unwatch(player.element)
    player.audio?.removeAttribute('src')
  }
  players.clear()
  transcripts.clear()
}

// A room drawn again: every transcript starts closed
export function closeTranscripts() {
  for (const player of players.values()) {
    if (player.text.dataset.state === 'done') openText(player, false)
  }
}

function draw(player) {
  const { element, meta, wave } = player
  // Ready once every piece is on this device (the worker's word; 'pending' while it records)
  const ready =
    !player.refused && player.done && player.links.length > 0 && player.status?.state === 'done'
  element.classList.toggle('is-recording', player.known && !player.done)
  element.classList.toggle('is-ready', ready)
  player.play.disabled = !ready
  if (player.reason && !ready) player.play.title = player.reason
  else player.play.removeAttribute('title')
  player.transcribe.hidden = !ready || player.text.dataset.state === 'busy'
  // a waveform nobody measured (undecodable, or flat) is a plain bar, never bars that look measured
  const heights = meta?.waveform || []
  const plain = heights.length === 0 || heights.every((bar) => bar === heights[0])
  wave.classList.toggle('is-plain', plain)
  const bars = wave.children
  for (let i = 0; i < BARS; i++) {
    const height = plain ? 0 : heights[Math.floor((i * heights.length) / BARS)]
    bars[i].style.setProperty('--bar', String(height / 100))
  }
  progress(player)
}

// The played part of the waveform and the time: elapsed while playing, the length otherwise
function progress(player) {
  const length = lengthOf(player)
  const at = player.audio && !player.audio.paused ? player.audio.currentTime * 1000 : null
  const fraction = at !== null && length ? Math.min(1, at / length) : player.position
  const played = Math.round(fraction * BARS)
  const bars = player.wave.children
  for (let i = 0; i < BARS; i++) bars[i].classList.toggle('is-played', i < played)
  player.wave.style.setProperty('--played', String(fraction)) // a plain bar's fill
  player.wave.setAttribute('aria-valuenow', String(Math.round(fraction * 100)))
  if (!player.known) player.time.textContent = '…'
  else if (!player.done) player.time.textContent = t('Recording…')
  else player.time.textContent = clock(at !== null ? at : length || 0)
}

function lengthOf(player) {
  const audio = player.audio
  if (audio && Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration * 1000
  return player.meta?.duration || 0
}

async function toggle(player) {
  if (playing === player && player.audio && !player.audio.paused) {
    pause(player)
    return
  }
  if (playing && playing !== player) pause(playing) // one voice message at a time
  playing = player
  try {
    await load(player)
  } catch (err) {
    console.error('voice message:', err.message)
    player.time.textContent = t("Can't play")
    return
  }
  // what its audio really lasts, once decoded: one past the limit plays nothing, whatever its
  // message said
  if (lengthOf(player) > MAX_MS + GRACE_MS) {
    player.refused = 'long'
    if (playing === player) playing = null
    drawStatus(player)
    return
  }
  if (playing !== player) return // another one started while this loaded
  const audio = player.audio
  const length = lengthOf(player) / 1000
  if (player.position > 0 && length) audio.currentTime = player.position * length
  audio.playbackRate = player.rate
  await audio.play().catch(() => {})
  player.element.classList.add('is-playing')
  player.play.replaceChildren(pauseIcon())
  player.play.setAttribute('aria-label', t('Pause voice message'))
  tick(player)
}

function pause(player) {
  if (player.audio) {
    player.audio.pause()
    const length = lengthOf(player) / 1000
    player.position = length ? player.audio.currentTime / length : 0
  }
  stopped(player)
}

function stopped(player) {
  cancelAnimationFrame(player.frame)
  player.element.classList.remove('is-playing')
  player.play.replaceChildren(icon('play'))
  player.play.setAttribute('aria-label', t('Play voice message'))
  if (playing === player) playing = null
  progress(player)
}

function tick(player) {
  progress(player)
  if (player.audio && !player.audio.paused) {
    player.frame = requestAnimationFrame(() => tick(player))
  }
}

// The pieces, in order, into a MediaSource: a recording's WebM has no length of its own, so
// a plain src couldn't seek; once every piece is in, the MediaSource knows it
function load(player) {
  if (player.loading) return player.loading
  player.element.classList.add('is-loading')
  busy(player.play, true)
  player.loading = (async () => {
    const audio = new window.Audio()
    audio.hidden = true
    player.element.append(audio) // kept with its bubble (and where a test can look)
    const source = new window.MediaSource()
    audio.src = URL.createObjectURL(source)
    await new Promise((resolve) => source.addEventListener('sourceopen', resolve, { once: true }))
    const buffer = source.addSourceBuffer(MIME)
    for (const data of await piecesOf(player)) {
      buffer.appendBuffer(data)
      await new Promise((resolve, reject) => {
        buffer.addEventListener('updateend', resolve, { once: true })
        buffer.addEventListener('error', () => reject(new Error('append failed')), { once: true })
      })
    }
    source.endOfStream()
    audio.addEventListener('ended', () => {
      player.position = 0
      stopped(player)
    })
    audio.addEventListener('durationchange', () => progress(player))
    player.audio = audio
    player.element.classList.remove('is-loading')
    busy(player.play, false)
  })()
  player.loading.catch(() => {
    player.loading = null
    player.element.classList.remove('is-loading')
    busy(player.play, false)
  })
  return player.loading
}

function busy(button, on) {
  button.classList.toggle('is-busy', on)
  if (on) button.setAttribute('aria-busy', 'true')
  else button.removeAttribute('aria-busy')
}

async function piecesOf(player) {
  const pieces = []
  for (const link of player.links) {
    if (!link) continue
    const res = await fetch(link)
    if (!res.ok) throw new Error('piece: ' + res.status)
    pieces.push(await res.arrayBuffer())
  }
  return pieces
}

function seekable(player) {
  const { wave } = player
  const seekTo = (fraction) => {
    fraction = Math.max(0, Math.min(1, fraction))
    player.position = fraction
    const length = lengthOf(player) / 1000
    if (player.audio && length) player.audio.currentTime = fraction * length
    progress(player)
  }
  const fractionAt = (event) => {
    const box = wave.getBoundingClientRect()
    return (event.clientX - box.left) / box.width
  }
  wave.addEventListener('pointerdown', (event) => {
    if (!player.done) return
    wave.setPointerCapture(event.pointerId)
    seekTo(fractionAt(event))
    const move = (next) => seekTo(fractionAt(next))
    const up = () => {
      wave.removeEventListener('pointermove', move)
      wave.removeEventListener('pointerup', up)
      if (playing !== player) toggle(player) // a tap on the waveform plays from there
    }
    wave.addEventListener('pointermove', move)
    wave.addEventListener('pointerup', up)
  })
  wave.addEventListener('keydown', (event) => {
    if (!player.done) return
    const current =
      player.audio && !player.audio.paused
        ? player.audio.currentTime / (lengthOf(player) / 1000 || 1)
        : player.position
    if (event.key === 'ArrowRight') seekTo(current + 0.05)
    else if (event.key === 'ArrowLeft') seekTo(current - 0.05)
    else if (event.key === ' ' || event.key === 'Enter') toggle(player)
    else return
    event.preventDefault()
  })
}

// ---- Transcribing, on this computer

async function transcribeIt(player) {
  if (player.text.dataset.state === 'busy') return
  player.text.dataset.state = 'busy'
  showText(player, t('Transcribing on this computer…'), true)
  player.transcribe.hidden = true
  try {
    const pieces = await piecesOf(player)
    const size = pieces.reduce((sum, piece) => sum + piece.byteLength, 0)
    const whole = new Uint8Array(size)
    let at = 0
    for (const piece of pieces) {
      whole.set(new Uint8Array(piece), at)
      at += piece.byteLength
    }
    // Decoded straight at Whisper's 16 kHz: the AudioContext resamples
    const context = new window.AudioContext({ sampleRate: WHISPER_RATE })
    const decoded = await context.decodeAudioData(whole.buffer)
    context.close()
    const samples = decoded.getChannelData(0)
    const parts = []
    const step = WHISPER_PIECE_S * WHISPER_RATE
    for (let from = 0; from < samples.length; from += step) {
      const result = await ai.transcribe(toInt16(samples.subarray(from, from + step)))
      if (result.text?.trim()) parts.push(result.text.trim())
    }
    const text = parts.join(' ') || t('No words were heard.')
    transcripts.set(player.clipId, text)
    showText(player, text)
  } catch (err) {
    player.text.dataset.state = ''
    player.transcribe.hidden = false
    // No model on this computer: nothing is transcribed, and no download starts
    showText(
      player,
      err.noModel
        ? t('Download a model in Settings → Notes & AI')
        : t("Couldn't transcribe it: {error}", { error: t(err.message) }),
      true
    )
  }
}

// open: false keeps a kept transcript closed (a player made again for a room drawn again)
function showText(player, text, quiet = false, open = true) {
  player.text.textContent = text
  player.text.classList.toggle('is-quiet', quiet)
  if (quiet) {
    player.text.hidden = false
    player.transcribe.hidden = true
    return
  }
  player.text.dataset.state = 'done'
  openText(player, open)
}

// Once there are words the button only opens and closes them
function openText(player, open) {
  player.text.hidden = !open
  player.transcribe.textContent = open ? t('Hide transcript') : t('Show transcript')
  player.transcribe.setAttribute('aria-expanded', String(open))
  player.transcribe.hidden = false
}

function toggleText(player) {
  openText(player, player.text.hidden)
}

function toInt16(samples) {
  const pcm = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return pcm
}

function pauseIcon() {
  const template = document.createElement('template')
  template.innerHTML =
    '<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></svg>'
  return template.content.firstElementChild
}
