// The composer's camera panel: a photo or a video message (recorder-video.js), picked with the
// switch at its top, and nothing leaves this computer before Send.
import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { fitLabel } from '../../ui/fit.js'
import { select as uiSelect } from '../../ui/select.js'
import { choose, onDevicesChange } from '../../media/devices.js'
import { h } from './dom.js'
// still loaded here, so every module loads in the order it did
import './clips.js'
import { sendFiles } from './files.js'
import { sizeOf } from './incoming.js'
// still loaded here, so every module loads in the order it did
import '../../limits.js'
import { watchHold } from './press.js'
import { snapSlot } from '../../ui/snap-note.js'
// still loaded here, so every module loads in the order it did
import '../../media/denied.js'
import {
  MAX_BYTES,
  recording,
  take,
  sending,
  begin,
  stop,
  dropTake,
  sendTake,
  discardRecording,
  timeLeft
} from './recorder-video.js'
import {
  stream,
  camera,
  reopen,
  fillCameras,
  switchCamera,
  showFlip,
  asSeen,
  stopStream
} from './recorder-camera.js'

const PHOTO_TYPE = 'image/jpeg'
const PHOTO_QUALITY = 0.9

export let ui = null
export let room = null
export let mode = 'video' // 'photo' | 'video'
export let still = null // { blob, url } the photo taken, waiting for Retake or Send
export let hold = null // { live(), ended() } while the composer's camera button is held (hold.js)

export function mountRecorder(panel, { closed }) {
  const preview = h('video', { class: 'recorder__preview', playsinline: '' })
  preview.muted = true // you see yourself, you don't hear yourself
  const photo = h('img', { class: 'recorder__still', alt: t('The photo you took'), hidden: true })
  const playback = h('video', {
    class: 'recorder__take',
    playsinline: '',
    controls: '',
    'aria-label': t('The video you recorded'),
    hidden: true
  })
  const flip = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--round btn--stage recorder__flip',
      'aria-label': t('Switch camera'),
      title: t('Switch camera'),
      hidden: true
    },
    icon('switchCamera')
  )
  const status = h('p', { class: 'recorder__status', 'aria-live': 'polite' })
  // a snap whose camera or microphone plug isn't connected says how to turn it on
  const snap = snapSlot('recorder__snap', { title: false })
  const hint = h('p', { class: 'recorder__hint', hidden: true })
  const holding = h('p', { class: 'recorder__holding', hidden: true })
  const cameraSelect = uiSelect({
    label: t('Camera'),
    className: 'input input--select recorder__camera-select'
  })
  const cameraRow = h('label', { class: 'recorder__camera' }, icon('video'), cameraSelect)
  cameraSelect.addEventListener('change', () => {
    choose('videoinput', cameraSelect.value)
    if (!isBusy()) reopen()
  })
  flip.addEventListener('click', () => switchCamera())
  // The buttons keep the width of their longest label, so the row doesn't move
  const discardLabel = fitLabel([t('Cancel'), t('Discard')])
  const discard = h('button', { type: 'button', class: 'btn btn--quiet recorder__cancel' })
  discard.append(discardLabel.element)
  const retakeLabel = fitLabel([t('Retake'), t('Record again')])
  const retake = h('button', { type: 'button', class: 'btn recorder__retake', hidden: true })
  retake.append(retakeLabel.element)
  const record = h(
    'button',
    { type: 'button', class: 'recorder__record', 'aria-label': t('Start recording') },
    h('span', { class: 'recorder__record-mark' })
  )
  const send = h(
    'button',
    { type: 'button', class: 'btn btn--primary recorder__send', hidden: true },
    icon('send'),
    t('Send')
  )
  const title = h('span', { class: 'recorder__title' })
  const modes = h('div', {
    class: 'seg recorder__modes',
    role: 'radiogroup',
    'aria-label': t('Photo or video')
  })
  const modeButtons = {}
  for (const [value, label] of [
    ['photo', t('Photo')],
    ['video', t('Video')]
  ]) {
    const button = h(
      'button',
      {
        type: 'button',
        role: 'radio',
        class: 'seg__item recorder__mode',
        dataset: { mode: value }
      },
      label
    )
    button.addEventListener('click', () => setMode(value))
    modeButtons[value] = button
    modes.append(button)
  }
  // A radio group: the arrows go to the other one
  modes.addEventListener('keydown', (event) => {
    if (!/^Arrow(Left|Right|Up|Down)$/.test(event.key)) return
    event.preventDefault()
    const other = mode === 'photo' ? 'video' : 'photo'
    setMode(other)
    modeButtons[mode].focus()
  })
  const stage = h('div', { class: 'recorder__stage' }, preview, photo, playback, flip, hint)
  panel.replaceChildren(
    h('div', { class: 'recorder__head' }, title, modes),
    stage,
    cameraRow,
    status,
    snap.element,
    holding,
    h('div', { class: 'actions recorder__actions' }, discard, retake, record, send)
  )
  // Nothing was sent, so Escape and Cancel (Discard) throw away whatever was recorded, at any time
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') cancel()
  })
  discard.addEventListener('click', () => cancel())
  // On Photo, a held shutter records a video message. Before its click handler: a hold's click is
  // swallowed
  watchHold(record, {
    allowed: () => mode === 'photo' && !isBusy() && ui.panel.dataset.state === 'ready',
    start(over) {
      if (mode !== 'photo' || isBusy() || !room || ui.panel.dataset.state !== 'ready') return false
      settings.set('cameraMode', 'video') // the panel then opens on Video, as last used
      holdToRecord(room, { ended: over })
    },
    release: releaseHold,
    cancel: cancelHold
  })
  record.addEventListener('click', () => {
    if (mode === 'photo') takePhoto()
    else if (recording) stop('review')
    else begin()
  })
  retake.addEventListener('click', () => again())
  send.addEventListener('click', () => (mode === 'photo' ? sendPhoto() : sendTake()))
  // A camera plugged in or out (an iPhone coming near, as Continuity Camera) while it's open
  onDevicesChange(() => {
    if (isOpen()) fillCameras()
  })
  ui = {
    panel,
    stage,
    preview,
    photo,
    playback,
    flip,
    status,
    snap,
    hint,
    holding,
    cameraSelect,
    cancel: discard,
    discardLabel,
    retake,
    retakeLabel,
    record,
    send,
    title,
    modes: modeButtons,
    closed
  }
  showMode(remembered())
}

export function isOpen() {
  return !!ui && !ui.panel.hidden
}

// While busy the panel stays with the room it was made for
export function isBusy() {
  return !!recording || !!take || sending
}

function remembered() {
  return settings.get('cameraMode') === 'photo' ? 'photo' : 'video'
}

// `mode` is the one it was last used in unless given
export async function openRecorder(next, { mode: wanted } = {}) {
  room = next
  showMode(wanted || remembered())
  ui.panel.hidden = false
  await reopen()
  if (!hold && ui.panel.dataset.state === 'ready') ui.record.focus()
}

// held: { live(), ended() }. The mode it opens in isn't remembered (the shutter's hold remembers
// Video itself)
export function holdToRecord(next, held) {
  if (isBusy()) return
  hold = held
  showHolding()
  if (!isOpen()) {
    openRecorder(next, { mode: 'video' })
  } else if (mode !== 'video') {
    room = next
    showMode('video')
    reopen() // records once the camera is ready
  } else if (ui.panel.dataset.state === 'ready') {
    room = next
    begin()
  }
}

// Let go: a recording stops into the review. Not recording yet: the panel stays open to record
// with its own button
export function releaseHold() {
  if (!endHold()) return
  if (recording) stop('released')
  else if (ui.panel.dataset.state === 'ready') ui.record.focus()
}

// Escape, the window losing the front or the pointer taken by the system, while held: whatever
// it recorded is thrown away and the panel closes
export function cancelHold() {
  if (!endHold()) return
  cancel()
}

export function endHold() {
  const held = hold
  hold = null
  showHolding()
  held?.ended()
  return !!held
}

export function showHolding() {
  if (!ui) return
  const text = !hold
    ? ''
    : recording
      ? t('Let go to stop and check it, Escape to cancel')
      : t('Keep holding: it records as soon as the camera is ready')
  ui.holding.textContent = text
  ui.holding.hidden = !text
}

function setMode(next) {
  if (isBusy()) return
  settings.set('cameraMode', next)
  if (next === mode) return
  showMode(next)
  if (isOpen()) reopen()
}

function showMode(next) {
  mode = next
  ui.panel.dataset.mode = next
  for (const [value, button] of Object.entries(ui.modes)) {
    button.setAttribute('aria-checked', String(value === next))
    button.tabIndex = value === next ? 0 : -1
  }
  const photo = next === 'photo'
  ui.title.replaceChildren(
    icon(photo ? 'camera' : 'video'),
    photo ? t('Photo') : t('Video message')
  )
  ui.panel.setAttribute('aria-label', photo ? t('Take a photo') : t('Record a video message'))
  dropPhoto()
}

// Not while it records or sends (cancel throws a recording away)
export function close() {
  if (!ui || ui.panel.hidden || recording || sending) return
  camera.turn++ // a camera still opening is let go
  endHold()
  stopStream()
  dropPhoto()
  dropTake()
  ui.panel.hidden = true
  ui.closed()
}

// Whatever was recorded is thrown away and the panel closes; not once Send was pressed
export function cancel() {
  if (!ui || ui.panel.hidden || sending) return
  if (recording) discardRecording()
  close()
}

// Retake, Record again, or a hold let go too soon: back to the camera, ready
export function again() {
  dropPhoto()
  dropTake()
  const [track] = stream?.getVideoTracks() || []
  if (track?.readyState === 'live' && !track.muted) {
    setState('ready')
    ui.record.focus()
  } else {
    reopen()
  }
}

// ---- A photo

// The camera's frame at the track's own size, mirrored when asSeen()
async function takePhoto() {
  if (mode !== 'photo' || !stream || ui.panel.dataset.state !== 'ready') return
  const video = ui.preview
  const width = video.videoWidth
  const height = video.videoHeight
  if (!width || !height) return
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (asSeen()) {
    context.translate(width, 0)
    context.scale(-1, 1)
  }
  context.drawImage(video, 0, 0, width, height)
  const turn = camera.turn
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, PHOTO_TYPE, PHOTO_QUALITY))
  if (!blob || turn !== camera.turn || mode !== 'photo' || ui.panel.hidden) return
  dropPhoto()
  still = { blob, url: URL.createObjectURL(blob) }
  ui.photo.src = still.url
  ui.photo.hidden = false
  ui.stage.classList.remove('is-flash')
  void ui.stage.offsetWidth // the flash plays again for the next photo
  ui.stage.classList.add('is-flash')
  setState('review')
  ui.send.focus()
}

// Send: a photo message, as a pasted image is sent (files.js)
function sendPhoto() {
  if (!still || !room) return
  const file = new window.File([still.blob], photoName(), { type: PHOTO_TYPE })
  sendFiles(room, [file])
  close()
}

export function dropPhoto() {
  if (!still || !ui) return
  URL.revokeObjectURL(still.url)
  still = null
  ui.photo.hidden = true
  ui.photo.removeAttribute('src')
}

function photoName() {
  const now = new Date()
  const two = (n) => String(n).padStart(2, '0')
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
  const time = `${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`
  return t('Photo {day} at {time}', { day, time }) + '.jpg'
}

// ready / starting / recording (seconds) / review (a photo or a recording to send; detail: why
// sending it failed) / sending / error (text)
export function setState(state, detail) {
  ui.panel.dataset.state = state
  const live = state === 'recording'
  const review = state === 'review' || state === 'sending'
  const photo = mode === 'photo'
  ui.record.hidden = review
  ui.retake.hidden = ui.send.hidden = !review
  ui.discardLabel.show(review && !photo ? t('Discard') : t('Cancel'))
  ui.retakeLabel.show(photo ? t('Retake') : t('Record again'))
  ui.cancel.disabled = ui.retake.disabled = ui.send.disabled = state === 'sending'
  ui.record.setAttribute(
    'aria-label',
    photo ? t('Take photo') : live ? t('Stop recording') : t('Start recording')
  )
  ui.record.classList.toggle('is-recording', live)
  ui.record.disabled = state !== 'ready' && !live && !hold // a held shutter keeps the pointer
  ui.cameraSelect.disabled = isBusy() || ui.cameraSelect.options.length < 2
  for (const button of Object.values(ui.modes)) button.disabled = isBusy()
  if (review) ui.hint.hidden = true
  showFlip()
  ui.status.classList.toggle('is-error', state === 'review' && !!detail)
  if (live) {
    const left = recording ? timeLeft(recording) : null
    ui.status.replaceChildren(
      h('i', { class: 'recorder__dot' }),
      h('b', { class: 'mono' }, clock(detail)),
      left === null ? '' : ' · ' + t('{time} left', { time: clock(left) }),
      ' · ' + t('Recording… nothing is sent yet')
    )
  } else if (state === 'ready') {
    ui.status.textContent = photo
      ? t('Take a photo and check it before it’s sent.')
      : t('Up to {size}. Nothing is sent until you press Send.', { size: sizeOf(MAX_BYTES) })
  } else if (state === 'sending') {
    ui.status.textContent = t('Sending…')
  } else if (review && detail) {
    ui.status.textContent = detail
  } else if (review) {
    const nothing = room?.name
      ? t('Nothing goes to {room} until you press Send.', { room: room.name })
      : t('Nothing goes to the room until you press Send.')
    if (photo || !take) ui.status.textContent = nothing
    else {
      ui.status.replaceChildren(
        h('b', { class: 'mono' }, clock(Math.round(take.ms / 1000))),
        ' · ' + nothing
      )
    }
  } else {
    ui.status.textContent = detail || t('Opening the camera…')
  }
}

function clock(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
