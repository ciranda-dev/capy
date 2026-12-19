import { t } from '../../i18n.js'
import { CLIP_MIME, sendClip } from './clips.js'
import { sizeOf } from './incoming.js'
import { BYTES } from '../../limits.js'
import {
  ui,
  room,
  mode,
  hold,
  isBusy,
  setState,
  endHold,
  showHolding,
  again,
  close
} from './recorder.js'
import { stream, asSeen } from './recorder-camera.js'

const PIECE_MS = 1000
const MAX_SECONDS = 120
export const MAX_BYTES = BYTES.clip
export const STOP_AT = MAX_BYTES - 1e6
const MEASURE_PIECES = 2
const MIN_HELD_MS = 1000
const MEASURED_MS = 5 * 60 * 1000

export let recording = null
export let take = null
export let sending = false

export function begin() {
  if (!stream || !room || isBusy() || mode !== 'video') return
  if (!window.MediaRecorder.isTypeSupported(CLIP_MIME)) {
    endHold()
    setState('error', t("This computer can't record {format}", { format: CLIP_MIME }))
    return
  }
  const mirror = asSeen() ? mirroredStream(stream) : null
  const recorder = new window.MediaRecorder(mirror ? mirror.stream : stream, {
    mimeType: CLIP_MIME,
    videoBitsPerSecond: 1000000,
    audioBitsPerSecond: 64000
  })
  const current = {
    recorder,
    pieces: [],
    bytes: 0,
    full: false,
    note: '',
    started: performance.now(),
    at: 0,
    timer: null,
    next: null,
    mirror: mirror ? mirror.stop : null,
    off: null
  }
  recorder.ondataavailable = (event) => {
    if (!event.data || event.data.size === 0) return
    current.pieces.push(event.data)
    current.bytes += event.data.size
    current.at = performance.now()
    if (current.bytes < STOP_AT || current.full || recording !== current) return
    current.full = true
    stop('review')
  }
  recorder.onstop = () => recorded(current)
  recorder.start(PIECE_MS)
  const cut = (note) => {
    if (recording !== current || current.next) return
    current.note = note
    stop('review')
  }
  const goneOf = (track) => () =>
    cut(
      track.kind === 'audio'
        ? t('The microphone went away, so it stopped there.')
        : t('The camera went away, so it stopped there.')
    )
  const gone = stream.getTracks().map((track) => [track, goneOf(track)])
  const hidden = () => {
    if (document.hidden) cut(t('Capy’s window was hidden, so it stopped there.'))
  }
  for (const [track, fn] of gone) track.addEventListener('ended', fn)
  if (mirror) document.addEventListener('visibilitychange', hidden)
  current.off = () => {
    for (const [track, fn] of gone) track.removeEventListener('ended', fn)
    document.removeEventListener('visibilitychange', hidden)
  }
  current.timer = setInterval(() => {
    const seconds = Math.floor((performance.now() - current.started) / 1000)
    setState('recording', seconds)
    if (seconds >= MAX_SECONDS) stop('review')
  }, 250)
  recording = current
  setState('recording', 0)
  showHolding()
  hold?.live?.()
}

function mirroredStream(source) {
  const canvas = document.createElement('canvas')
  canvas.width = ui.preview.videoWidth || source.getVideoTracks()[0]?.getSettings().width || 640
  canvas.height = ui.preview.videoHeight || source.getVideoTracks()[0]?.getSettings().height || 360
  const context = canvas.getContext('2d')
  let drawing = true
  const draw = () => {
    if (!drawing) return
    if (ui.preview.readyState >= 2) {
      context.save()
      context.translate(canvas.width, 0)
      context.scale(-1, 1)
      context.drawImage(ui.preview, 0, 0, canvas.width, canvas.height)
      context.restore()
    }
    requestAnimationFrame(draw)
  }
  draw()
  const stream = canvas.captureStream(30)
  for (const audio of source.getAudioTracks()) stream.addTrack(audio)
  return {
    stream,
    stop() {
      drawing = false
      for (const track of stream.getVideoTracks()) track.stop()
    }
  }
}

export function timeLeft(current, now = performance.now()) {
  if (current.pieces.length < MEASURE_PIECES || current.at <= current.started) return null
  const rate = current.bytes / (current.at - current.started)
  const byBytes = (STOP_AT - current.bytes) / rate - (now - current.at)
  const byTime = MAX_SECONDS * 1000 - (now - current.started)
  return Math.max(0, Math.ceil(Math.min(byBytes, byTime) / 1000))
}

export function stop(next) {
  if (!recording) return
  recording.next = next
  clearInterval(recording.timer)
  if (recording.recorder.state !== 'inactive') recording.recorder.stop()
}

function recorded(current) {
  clearInterval(current.timer)
  current.mirror?.()
  current.off?.()
  if (recording === current) recording = null
  if (current.next === 'discard' || !ui || ui.panel.hidden) return
  endHold()
  const ms = Math.round(performance.now() - current.started)
  const next = current.next || 'review'
  if (current.pieces.length === 0 || (next === 'released' && ms < MIN_HELD_MS)) {
    again()
    return
  }
  // drop the last pieces to stay under MAX_BYTES: a WebM cut after a piece still plays
  while (current.bytes > MAX_BYTES && current.pieces.length > 1) {
    current.bytes -= current.pieces.pop().size
  }
  take = { pieces: current.pieces, ms, url: null }
  const why = current.full ? full() : null
  showTake(why || current.note)
}

function full() {
  return t('Video messages can be up to {size}, so it stopped there.', { size: sizeOf(MAX_BYTES) })
}

function showTake(note = '') {
  const current = take
  const source = new window.MediaSource()
  current.url = URL.createObjectURL(source)
  source.addEventListener(
    'sourceopen',
    () => {
      fill(current, source).catch((err) => console.error('video message preview:', err.message))
    },
    { once: true }
  )
  ui.playback.src = current.url
  ui.playback.hidden = false
  setState('review', note)
  ui.send.focus()
}

async function fill(current, source) {
  const buffer = source.addSourceBuffer(CLIP_MIME)
  for (const piece of current.pieces) {
    const data = await piece.arrayBuffer()
    if (take !== current || source.readyState !== 'open') return
    buffer.appendBuffer(data)
    await new Promise((resolve, reject) => {
      buffer.addEventListener('updateend', resolve, { once: true })
      buffer.addEventListener('error', () => reject(new Error('append failed')), { once: true })
    })
  }
  if (take === current && source.readyState === 'open') source.endOfStream()
}

export function dropTake() {
  if (!take || !ui) return
  if (take.url) URL.revokeObjectURL(take.url)
  take = null
  ui.playback.pause()
  ui.playback.hidden = true
  ui.playback.removeAttribute('src')
  ui.playback.load()
}

export async function sendTake() {
  const current = take
  if (!current || !room || sending) return
  sending = true
  ui.playback.pause()
  setState('sending')
  let failed = null
  const played = ui.playback.duration
  const ms = Number.isFinite(played) && played > 0 ? Math.round(played * 1000) : current.ms
  const meta = ms <= MEASURED_MS ? { duration: ms, waveform: [] } : null
  try {
    await sendClip(room.id, current.pieces, meta ? { meta } : {})
  } catch (err) {
    failed = err
  }
  sending = false
  if (take !== current) return
  if (!failed) {
    close()
    return
  }
  setState(
    'review',
    failed.message ? t(failed.message) : t("Couldn't send the video message. Try again.")
  )
}

export function discardRecording() {
  const current = recording
  recording = null
  current.next = 'discard'
  clearInterval(current.timer)
  if (current.recorder.state !== 'inactive') current.recorder.stop()
}
