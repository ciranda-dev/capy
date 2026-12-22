import * as bus from '../../bus.js'
import * as ai from '../../ai.js'
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import '../../media/devices.js'
import '../../media/mic.js'
import { h } from './dom.js'
import { rooms } from './state.js'
import { indexOf, scheduleIndex } from '../../ask-index.js'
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
import { TEXT } from '../../limits.js'

const SPEEDS = [1, 1.5, 2]
const WHISPER_RATE = 16000
const WHISPER_PIECE_S = 25

const players = new Map()
const transcripts = new Map()
let playing = null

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
    status: null,
    line,
    reason: '',
    meta: null,
    refused: null,
    manual: false,
    audio: null,
    loading: null,
    position: 0,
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

for (const kind of ['voice-text', 'picture-text']) {
  bus.on(kind, ({ roomId }) => {
    if (indexOf(roomId)) scheduleIndex(roomId, 0)
  })
}

bus.on('error', ({ request, message }) => {
  if (request === 'set-voice-text') console.error('voice transcript:', message)
})

bus.on('file-progress', ({ roomId, messageId, ...status }) => {
  const player = players.get(messageId)
  if (!player || player.roomId !== roomId) return
  player.status = status
  drawStatus(player)
})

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

export function voiceUpdate({
  clipId,
  fragments = [],
  done = false,
  meta = null,
  manual,
  refused,
  text
}) {
  if (typeof text === 'string' && !transcripts.has(clipId)) {
    transcripts.set(clipId, text || t('No words were heard.'))
  }
  const player = players.get(clipId)
  if (!player) return
  if (transcripts.has(clipId) && !player.text.dataset.state) {
    showText(player, transcripts.get(clipId), false, false)
  }
  for (const { fragIdx, link } of fragments) player.links[fragIdx] = link
  const ended = done && !player.done
  player.done = done
  player.known = true
  player.manual = !!manual
  if (refused) player.refused = refused
  if (meta) player.meta = meta
  if (ended) rewatch(player.element)
  drawStatus(player)
}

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

export function closeTranscripts() {
  for (const player of players.values()) {
    if (player.text.dataset.state === 'done') openText(player, false)
  }
}

function draw(player) {
  const { element, meta, wave } = player
  const ready =
    !player.refused && player.done && player.links.length > 0 && player.status?.state === 'done'
  element.classList.toggle('is-recording', player.known && !player.done)
  element.classList.toggle('is-ready', ready)
  player.play.disabled = !ready
  if (player.reason && !ready) player.play.title = player.reason
  else player.play.removeAttribute('title')
  player.transcribe.hidden = !ready || player.text.dataset.state === 'busy'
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

function progress(player) {
  const length = lengthOf(player)
  const at = player.audio && !player.audio.paused ? player.audio.currentTime * 1000 : null
  const fraction = at !== null && length ? Math.min(1, at / length) : player.position
  const played = Math.round(fraction * BARS)
  const bars = player.wave.children
  for (let i = 0; i < BARS; i++) bars[i].classList.toggle('is-played', i < played)
  player.wave.style.setProperty('--played', String(fraction))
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
  if (playing && playing !== player) pause(playing)
  playing = player
  try {
    await load(player)
  } catch (err) {
    console.error('voice message:', err.message)
    player.time.textContent = t("Can't play")
    return
  }
  if (lengthOf(player) > MAX_MS + GRACE_MS) {
    player.refused = 'long'
    if (playing === player) playing = null
    drawStatus(player)
    return
  }
  if (playing !== player) return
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

function load(player) {
  if (player.loading) return player.loading
  player.element.classList.add('is-loading')
  busy(player.play, true)
  player.loading = (async () => {
    const audio = new window.Audio()
    audio.hidden = true
    player.element.append(audio)
    const source = new window.MediaSource()
    audio.src = URL.createObjectURL(source)
    await new Promise((resolve) => source.addEventListener('sourceopen', resolve, { once: true }))
    const buffer = source.addSourceBuffer(MIME)
    for (const data of await piecesOf(player.links)) {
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

async function piecesOf(links) {
  const pieces = []
  for (const link of links) {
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
      if (playing !== player) toggle(player)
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

async function transcribeIt(player) {
  if (player.text.dataset.state === 'busy') return
  player.text.dataset.state = 'busy'
  showText(player, t('Transcribing on this computer…'), true)
  player.transcribe.hidden = true
  try {
    const parts = []
    for (const pcm of whisperPieces(await samplesOf(player.links))) {
      const result = await ai.transcribe(pcm)
      if (result.text?.trim()) parts.push(result.text.trim())
    }
    showText(player, keepWords(player.roomId, player.clipId, parts))
  } catch (err) {
    player.text.dataset.state = ''
    player.transcribe.hidden = false
    showText(
      player,
      err.noModel
        ? t('Download a model in Settings → Notes & AI')
        : t("Couldn't transcribe it: {error}", { error: t(err.message) }),
      true
    )
  }
}

export async function samplesOf(links) {
  const pieces = await piecesOf(links)
  const size = pieces.reduce((sum, piece) => sum + piece.byteLength, 0)
  const whole = new Uint8Array(size)
  let at = 0
  for (const piece of pieces) {
    whole.set(new Uint8Array(piece), at)
    at += piece.byteLength
  }
  const context = new window.AudioContext({ sampleRate: WHISPER_RATE })
  try {
    return (await context.decodeAudioData(whole.buffer)).getChannelData(0)
  } finally {
    context.close()
  }
}

export function* whisperPieces(samples) {
  const step = WHISPER_PIECE_S * WHISPER_RATE
  for (let from = 0; from < samples.length; from += step) {
    yield toInt16(samples.subarray(from, from + step))
  }
}

// kept on this device for search and Ask, an empty one so nothing transcribes it again
export function keepWords(roomId, clipId, parts) {
  const text = parts.join(' ')
  transcripts.set(clipId, text || t('No words were heard.'))
  if (!rooms.get(roomId)?.secure) {
    bus.send('set-voice-text', { roomId, clipId, text: text.slice(0, TEXT.voiceText.max) })
  }
  const player = players.get(clipId)
  if (player && !player.text.dataset.state) showText(player, transcripts.get(clipId), false, false)
  return transcripts.get(clipId)
}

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
