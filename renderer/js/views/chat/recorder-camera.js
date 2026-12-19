import * as settings from '../../settings.js'
import { t } from '../../i18n.js'
import { openCameraStream, listDevices, chosen, choose, cameraOf } from '../../media/devices.js'
import { snapLine, unavailable } from '../../ui/snap-note.js'
import { micDenied, cameraDenied, cameraBusy } from '../../media/denied.js'
import { ui, mode, hold, still, isBusy, setState, endHold, dropPhoto } from './recorder.js'
import { begin, dropTake } from './recorder-video.js'

const FIRST_FRAME_MS = 5000
const SETTLE_MS = 800
const DARK = 14

export let stream = null
export const camera = { turn: 0, sampler: null, off: null, count: 0 }

export async function reopen() {
  stopStream()
  dropPhoto()
  dropTake()
  const turn = ++camera.turn
  setState('starting', t('Opening the camera…'))
  ui.snap.clear()
  let next
  try {
    next = await openCameraStream(mode === 'photo' ? { still: true } : { audio: true })
  } catch (err) {
    if (turn !== camera.turn) return
    const micHeld = err.name === 'NotAllowedError' && mode === 'video' && (await cameraOpens())
    if (turn !== camera.turn) return
    endHold()
    setState(
      'error',
      micHeld
        ? micDenied()
        : err.name === 'NotAllowedError'
          ? cameraDenied()
          : err.name === 'NotReadableError'
            ? cameraBusy()
            : t("Couldn't open the camera.")
    )
    fillCameras()
    if (!unavailable(err)) return
    const held = await ui.snap.check(mode === 'photo' ? ['camera'] : ['camera', 'microphone'])
    if (held && turn === camera.turn) setState('error', snapLine(held.kinds))
    return
  }
  if (turn !== camera.turn || ui.panel.hidden) {
    for (const track of next.getTracks()) track.stop()
    return
  }
  stream = next
  ui.preview.classList.toggle('is-as-is', !facesYou(stream.getVideoTracks()[0]))
  ui.preview.srcObject = stream
  ui.preview.play().catch(() => {})
  fillCameras()
  await watchCamera(turn)
}

async function cameraOpens() {
  try {
    const probe = await openCameraStream()
    for (const track of probe.getTracks()) track.stop()
    return true
  } catch {
    return false
  }
}

function facesYou(track) {
  if (!track) return true
  return track.getSettings().facingMode !== 'environment' && !/desk view/i.test(track.label)
}

export function asSeen() {
  const [track] = stream?.getVideoTracks() || []
  return !!track && facesYou(track) && settings.get('sendAsSeen') !== false
}

export async function fillCameras() {
  const lists = await listDevices().catch(() => null)
  if (!lists) return
  const select = ui.cameraSelect
  const inUse = chosen('videoinput') || cameraOf(stream)
  select.setOptions(lists.videoinput.map((device) => ({ value: device.id, label: device.label })))
  if (lists.videoinput.some((device) => device.id === inUse)) select.value = inUse
  select.disabled = isBusy() || lists.videoinput.length < 2
  camera.count = lists.videoinput.length
  showFlip()
}

export async function switchCamera() {
  if (isBusy()) return
  const lists = await listDevices().catch(() => null)
  const all = lists?.videoinput || []
  const named = all.filter((device) => device.id)
  const ring = named.length >= 2 ? named : all
  if (ring.length < 2 || isBusy()) return
  const inUse = cameraOf(stream) || chosen('videoinput')
  const at = ring.findIndex((device) => device.id === inUse)
  const next = ring[(at + 1) % ring.length]
  choose('videoinput', next.id)
  ui.cameraSelect.value = next.id
  reopen()
}

export function showFlip() {
  const state = ui.panel.dataset.state
  ui.flip.hidden = camera.count < 2 || state === 'review' || state === 'sending'
  ui.flip.disabled = isBusy()
}

async function watchCamera(turn) {
  const [track] = stream.getVideoTracks()
  if (!track) {
    endHold()
    return setState('error', t('This camera gives no picture.'))
  }
  const name = track.label || t('the camera')
  setState('starting', t('Starting {camera}…', { camera: name }))
  const shown = await firstFrame(ui.preview, FIRST_FRAME_MS)
  if (turn !== camera.turn) return
  if (!shown) {
    endHold()
    setState(
      'error',
      t('No picture from {camera}. Check that no other app is using it, or pick another camera.', {
        camera: name
      })
    )
    return
  }
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
  if (turn !== camera.turn) return
  setState('ready')

  const off = () => {
    if (turn !== camera.turn || isBusy() || still) return
    setState(
      'error',
      t('{camera} is off. Pick another camera, or open it again.', { camera: name })
    )
  }
  const on = () => {
    if (turn === camera.turn && !isBusy() && ui.panel.dataset.state === 'error') {
      setState('ready')
    }
  }
  track.addEventListener('mute', off)
  track.addEventListener('unmute', on)
  track.addEventListener('ended', off)
  camera.off = () => {
    track.removeEventListener('mute', off)
    track.removeEventListener('unmute', on)
    track.removeEventListener('ended', off)
  }
  if (track.muted) off()
  camera.sampler = setInterval(() => showLight(sampleLight(ui.preview)), 700)
  if (hold && mode === 'video' && ui.panel.dataset.state === 'ready') begin()
}

function firstFrame(video, timeout) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeout)
    const done = () => {
      clearTimeout(timer)
      resolve(true)
    }
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(done)
    else video.addEventListener('loadeddata', done, { once: true })
  })
}

const probe = document.createElement('canvas')
probe.width = 32
probe.height = 18
function sampleLight(video) {
  if (!video.videoWidth) return null
  const context = probe.getContext('2d', { willReadFrequently: true })
  context.drawImage(video, 0, 0, probe.width, probe.height)
  const data = context.getImageData(0, 0, probe.width, probe.height).data
  let sum = 0
  let max = 0
  for (let i = 0; i < data.length; i += 4) {
    const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    sum += luma
    if (luma > max) max = luma
  }
  return { mean: sum / (data.length / 4), max }
}

function showLight(light) {
  const hint =
    !light || still || isBusy()
      ? ''
      : light.max < 4
        ? t('The picture is black. Is the camera covered, or is another camera the one you meant?')
        : light.mean < DARK
          ? t('The picture is very dark. Turn on a light, or pick another camera.')
          : ''
  ui.hint.textContent = hint
  ui.hint.hidden = !hint
}

export function stopStream() {
  clearInterval(camera.sampler)
  camera.sampler = null
  if (camera.off) camera.off()
  camera.off = null
  if (stream) for (const track of stream.getTracks()) track.stop()
  stream = null
  ui.preview.srcObject = null
  ui.hint.hidden = true
}
