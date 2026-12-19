// Video messages in the conversation, played the way the docs' live camera viewer plays: every
// piece is fetched from its blob server link and appended to a MediaSource strictly in order, since
// WebM is one continuous stream and a gap or a piece out of order breaks the <video> for good. A
// video message is recorded first and sent whole (recorder.js), so a clip that hasn't ended is one
// whose pieces are still on their way: no LIVE, its length so far, and it plays from the start,
// following the pieces as they come (an older Capy sends a clip while it records, which plays that
// way too). One that ended plays from the start, and again.
// Before you press play the bubble shows a frame from the clip's first piece, half a second in (the
// camera's very first frames can be dark while it adjusts), at the clip's own shape; the rest loads
// when you press play. A player is the same element across redraws of the list, so it keeps playing
// while messages come in.
// What this device has of the clip's pieces is measured by the worker while the bubble is on screen
// and said over the stage in the files' own words (incoming.js): Downloading · x of y, Waiting for
// Ana to be online, Couldn't download with Try again. The pieces are appended as they come, so the
// video plays while it downloads; Play waits while nobody has the pieces or the download failed,
// with the reason as its title, and the poster waits until its piece is coming.
// sendClip is how a recording goes into the room, a video message's or a voice message's
// (voice.js): clip-start, its pieces in order, clip-end.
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
const POSTER_AT = 0.5 // seconds into the first piece the poster frame is taken
const POSTER_WIDTH = 640 // px: the poster's size at most, a bubble is narrower
const OPEN_MS = 30000 // the most a clip-start waits for the worker's answer

const players = new Map() // clip id -> player
const posters = new Map() // clip id -> { url, width, height }, kept across redraws
let sends = Promise.resolve() // the recordings going into rooms, one after the other

// A finished recording into the room as a clip (kind 'voice' and its meta for a voice message): the
// worker opens the clip (its message is in the room from then on), then gets the pieces in order
// and the end, as the docs' addFragment takes them. One recording at a time, so each clip-started
// answers its own clip-start. Resolves with the clip's id once every piece is on its way; rejects
// with the worker's refusal of clip-start, and then nothing was sent
export function sendClip(roomId, pieces, { kind, meta } = {}) {
  const sent = sends.then(async () => {
    const clipId = await openClip(roomId, kind)
    for (const piece of pieces) {
      bus.send('clip-chunk', { roomId, clipId, data: await toBase64(piece) })
    }
    bus.send('clip-end', { roomId, clipId, ...(meta && { meta }) })
    return clipId
  })
  sends = sent.catch(() => {})
  return sent
}

// The worker's answer to clip-start: the clip's id, or its refusal (and no answer at all, from
// a worker that's gone, counts as one)
function openClip(roomId, kind) {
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
    bus.send('clip-start', { roomId, ...(kind && { kind }) })
  })
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new window.FileReader()
    // data:video/webm;codecs=vp8,opus;base64,… — the type has a comma of its own
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(';base64,') + 8))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

// The player for a video message, made once per clip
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
      // over the video, the standard's stage round (xl)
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
    veil('video') // over the clip while the privacy screen hides it
  )
  player = {
    roomId,
    clipId: message.id,
    element,
    video,
    poster,
    posterLoading: false,
    author,
    status: null, // what the worker measured: { state, bytes, size, sources }
    line,
    play,
    reason: '', // the words the line says, which Play waits for
    badge,
    note,
    links: [], // fragIdx -> link
    manual: false, // it waits for its Download
    duration: null, // ms, as its recorder measured it, when its end says
    mine: !!message.mine,
    done: false,
    known: false, // the worker answered at least once
    source: null,
    buffer: null,
    next: 0, // the next piece to append
    caughtUp: false,
    wake: null
  }
  players.set(message.id, player)
  play.addEventListener('click', () => {
    // the privacy screen is on: the video doesn't play, the click shows it
    if (privacy.on()) {
      privacy.reveal(element)
      return
    }
    start(player)
  })
  video.addEventListener('durationchange', () => show(player)) // the badge's real length
  video.addEventListener('loadedmetadata', () => shape(player, video.videoWidth, video.videoHeight))
  if (posters.has(message.id)) showPoster(player, posters.get(message.id))
  video.addEventListener('ended', () => element.classList.add('is-ended'))
  video.addEventListener('play', () => element.classList.remove('is-ended'))
  show(player)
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
  maybePoster(player)
})

// Download automatically changed: each video message is asked about again (after app.js has told
// the worker, which it does once this key's own listeners ran)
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

// Over the stage; Play waits while nothing is coming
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

// The worker's answer to get-clip, and each time the clip grows until it ends. `manual`: it waits
// for its Download (no links came); the measured length its recorder kept (`meta.duration`) is its
// badge's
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
  if (ended) rewatch(player.element) // it had no pieces to measure until it ended
  maybePoster(player)
}

// The first piece is asked of the blob server once it is here or coming: a request for blocks
// nobody online has would hang and hold one of the few connections the page has to it
function maybePoster(player) {
  if (!player.links[0] || player.posterLoading || posters.has(player.clipId)) return
  const state = player.status?.state
  if (player.done && state !== 'done' && state !== 'downloading') return
  loadPoster(player)
}

// The poster: the first piece, decoded off-screen, half a second in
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

// A still from one WebM piece (it starts with the stream's header, so it decodes alone)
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

// The player takes the clip's own shape: a portrait clip is narrower, not letterboxed
function shape(player, width, height) {
  if (!width || !height) return
  player.element.style.aspectRatio = width + ' / ' + height
  player.element.classList.toggle('is-portrait', height > width)
}

// Logged out: the players of the old identity's rooms go
export function resetClips() {
  for (const player of players.values()) {
    unwatch(player.element)
    player.video.removeAttribute('src')
    player.video.load()
  }
  players.clear()
}

// Its length (so far, while its pieces are on their way), and a word while there's nothing
// to show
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

// Its length in seconds, as measured: the video's own once it knows it, else what its recorder
// measured; null when neither is known: no badge, never the count of its pieces (a partial last one
// isn't a second)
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

// Appends the pieces in order as they come, as the docs' playSession loop does
async function pump(player) {
  const { video, source, buffer } = player
  while (source.readyState === 'open') {
    if (video.error) throw new Error(video.error.message || 'decode error')
    const link = player.links[player.next]
    if (!link) {
      if (player.done && player.next >= player.links.length) {
        if (player.next === 0) return // nothing was recorded: nothing to end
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
    // A clip that ended plays from the start at once; one still arriving once it has what's here
    if (player.done || player.caughtUp) video.play().catch(() => {})
  }
}
