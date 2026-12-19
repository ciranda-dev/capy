import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import * as privacy from '../../privacy.js'
import { veil } from '../../ui/veil.js'
import { h } from './dom.js'
import {
  download,
  drawLine,
  retry,
  rewatch,
  statusLine,
  unwatch,
  watchOnScreen
} from './incoming.js'

export const CLIP_MIME = 'video/webm;codecs="vp8,opus"'
const POSTER_AT = 0.5
const POSTER_WIDTH = 640
const OPEN_MS = 30000

const players = new Map()
const posters = new Map()
let sends = Promise.resolve()

export function sendClip(roomId, pieces, { kind, meta, comment } = {}) {
  const sent = sends.then(async () => {
    const clipId = await openClip(roomId, kind, comment)
    for (const piece of pieces) {
      bus.send('clip-chunk', { roomId, clipId, data: await toBase64(piece) })
    }
    bus.send('clip-end', { roomId, clipId, ...(meta && { meta }) })
    return clipId
  })
  sends = sent.catch(() => {})
  return sent
}

function openClip(roomId, kind, comment) {
  return new Promise((resolve, reject) => {
    const offStarted = bus.on('clip-started', (message) => {
      if (message.roomId !== roomId) return
      off()
      resolve(message.clipId)
    })
    const offError = bus.on('error', (message) => {
      if (message.request !== 'clip-start') return
      off()
      reject(new Error(message.message))
    })
    const timer = setTimeout(() => {
      off()
      reject(new Error(''))
    }, OPEN_MS)
    function off() {
      clearTimeout(timer)
      offStarted()
      offError()
    }
    bus.send('clip-start', { roomId, ...(kind && { kind }), ...(comment && { comment }) })
  })
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(';base64,') + 8))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export function clipPlayer(roomId, message, author = '') {
  let player = players.get(message.id)
  if (player) {
    if (author !== player.author) {
      player.author = author
      drawStatus(player)
    }
    return player.element
  }
  const video = h('video', { class: 'clip__video', playsinline: '', preload: 'none' })
  const badge = h('span', { class: 'clip__badge' })
  const play = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--round btn--xl btn--stage clip__play',
      'aria-label': t('Play video message')
    },
    icon('play')
  )
  const note = h('span', { class: 'clip__note' })
  const poster = h('img', { class: 'clip__poster', alt: '', hidden: true })
  const line = statusLine({
    over: true,
    onRetry: () => again(players.get(message.id)),
    onDownload: () => download(roomId, message.id)
  })
  const element = h(
    'div',
    { class: 'clip', dataset: { clip: message.id } },
    poster,
    video,
    badge,
    play,
    note,
    line.element,
    veil('video')
  )
  player = {
    roomId,
    clipId: message.id,
    element,
    video,
    poster,
    posterLoading: false,
    author,
    status: null,
    line,
    play,
    reason: '',
    badge,
    note,
    links: [],
    manual: false,
    duration: null,
    mine: !!message.mine,
    done: false,
    known: false,
    source: null,
    buffer: null,
    next: 0,
    caughtUp: false,
    wake: null
  }
  players.set(message.id, player)
  play.addEventListener('click', () => {
    if (privacy.on()) {
      privacy.reveal(element)
      return
    }
    start(player)
  })
  video.addEventListener('durationchange', () => show(player))
  video.addEventListener('loadedmetadata', () => shape(player, video.videoWidth, video.videoHeight))
  if (posters.has(message.id)) showPoster(player, posters.get(message.id))
  video.addEventListener('ended', () => element.classList.add('is-ended'))
  video.addEventListener('play', () => element.classList.remove('is-ended'))
  show(player)
  bus.send('get-clip', { roomId, clipId: message.id })
  watchOnScreen(element, roomId, message.id)
  return element
}

bus.on('file-progress', ({ roomId, messageId, ...status }) => {
  const player = players.get(messageId)
  if (!player || player.roomId !== roomId) return
  player.status = status
  drawStatus(player)
  maybePoster(player)
})

settings.onChange('downloads', () =>
  setTimeout(() => {
    for (const player of players.values()) {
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
  const state = player.status?.state
  const busy = state === 'downloading' || state === 'waiting' || state === 'locked'
  player.element.setAttribute('aria-busy', busy ? 'true' : 'false')
  player.reason = drawLine(player.line, { state, status: player.status, what: t('Video message') })
  const blocked =
    state === 'waiting' || state === 'locked' || state === 'failed' || state === 'manual'
  player.play.disabled = blocked && !player.source
  if (blocked) player.play.title = player.reason
  else player.play.removeAttribute('title')
  show(player)
}

export function clipUpdate({ clipId, fragments = [], done = false, manual = false, meta = null }) {
  const player = players.get(clipId)
  if (!player) return
  player.manual = manual
  if (Number.isSafeInteger(meta?.duration)) player.duration = meta.duration
  for (const { fragIdx, link } of fragments) player.links[fragIdx] = link
  const ended = done && !player.done
  player.done = done
  player.known = true
  show(player)
  if (player.wake) player.wake()
  if (ended) rewatch(player.element)
  maybePoster(player)
}

function maybePoster(player) {
  if (!player.links[0] || player.posterLoading || posters.has(player.clipId)) return
  const state = player.status?.state
  if (player.done && state !== 'done' && state !== 'downloading') return
  loadPoster(player)
}

async function loadPoster(player) {
  player.posterLoading = true
  try {
    const res = await fetch(player.links[0])
    if (!res.ok) return
    const frame = await frameOf(await res.arrayBuffer())
    if (!frame) return
    posters.set(player.clipId, frame)
    showPoster(player, frame)
  } catch (err) {
    console.error('video message poster:', err.message)
  } finally {
    player.posterLoading = false
  }
}

function frameOf(data) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.muted = true
    const source = new window.MediaSource()
    const url = URL.createObjectURL(source)
    const done = (frame) => {
      clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      resolve(frame)
    }
    const timer = setTimeout(() => done(null), 8000)
    source.addEventListener(
      'sourceopen',
      () => {
        try {
          const buffer = source.addSourceBuffer(CLIP_MIME)
          buffer.addEventListener(
            'updateend',
            () => {
              const end = video.buffered.length ? video.buffered.end(0) : 0
              video.currentTime = Math.max(0, Math.min(POSTER_AT, end - 0.05))
            },
            { once: true }
          )
          buffer.appendBuffer(data)
        } catch {
          done(null)
        }
      },
      { once: true }
    )
    video.addEventListener(
      'seeked',
      () => {
        if (!video.videoWidth) return done(null)
        const scale = Math.min(1, POSTER_WIDTH / video.videoWidth)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(video.videoWidth * scale)
        canvas.height = Math.round(video.videoHeight * scale)
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
        done({
          url: canvas.toDataURL('image/jpeg', 0.82),
          width: video.videoWidth,
          height: video.videoHeight
        })
      },
      { once: true }
    )
    video.src = url
  })
}

function showPoster(player, frame) {
  player.poster.src = frame.url
  player.poster.hidden = false
  shape(player, frame.width, frame.height)
}

function shape(player, width, height) {
  if (!width || !height) return
  player.element.style.aspectRatio = width + ' / ' + height
  player.element.classList.toggle('is-portrait', height > width)
}

export function resetClips() {
  for (const player of players.values()) {
    unwatch(player.element)
    player.video.removeAttribute('src')
    player.video.load()
  }
  players.clear()
}

function show(player) {
  const pending = !player.done
  player.element.classList.toggle('is-pending', pending)
  const count = player.links.filter(Boolean).length
  const seconds = length(player)
  player.badge.hidden = seconds === null
  player.badge.textContent = seconds === null ? '' : clock(seconds)
  player.note.textContent = !player.known
    ? t('Loading…')
    : count > 0 || player.reason
      ? ''
      : !pending
        ? t('Nothing was recorded')
        : player.mine
          ? t('Sending…')
          : t('Loading…')
}

function length(player) {
  if (Number.isFinite(player.video.duration)) return Math.round(player.video.duration)
  if (Number.isSafeInteger(player.duration)) return Math.round(player.duration / 1000)
  return null
}

function clock(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function start(player) {
  if (player.source) {
    player.video.play().catch(() => {})
    return
  }
  player.element.classList.add('is-playing')
  player.video.controls = true
  const source = new window.MediaSource()
  player.source = source
  player.video.src = URL.createObjectURL(source)
  source.addEventListener('sourceopen', () => {
    player.buffer = source.addSourceBuffer(CLIP_MIME)
    pump(player).catch((err) => {
      console.error('video message:', err.message)
      player.note.textContent = t("This video message can't play")
    })
  })
}

async function pump(player) {
  const { video, source, buffer } = player
  while (source.readyState === 'open') {
    if (video.error) throw new Error(video.error.message || 'decode error')
    const link = player.links[player.next]
    if (!link) {
      if (player.done && player.next >= player.links.length) {
        if (player.next === 0) return
        source.endOfStream()
        show(player)
        return
      }
      if (!player.caughtUp && player.next > 0) {
        player.caughtUp = true
        video.play().catch(() => {})
      }
      await new Promise((resolve) => {
        player.wake = resolve
        setTimeout(resolve, 1000)
      })
      player.wake = null
      continue
    }
    const res = await fetch(link)
    if (!res.ok) throw new Error('piece ' + player.next + ': ' + res.status)
    const data = await res.arrayBuffer()
    if (source.readyState !== 'open') return
    buffer.appendBuffer(data)
    await new Promise((resolve, reject) => {
      buffer.addEventListener('updateend', resolve, { once: true })
      buffer.addEventListener('error', () => reject(new Error('append failed')), { once: true })
    })
    player.next++
    if (player.done || player.caughtUp) video.play().catch(() => {})
  }
}
