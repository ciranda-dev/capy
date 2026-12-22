import * as bus from '../../bus.js'
import * as privacy from '../../privacy.js'
import { getMe, tagOf } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { toast } from '../../ui/toast.js'
import { toBase64, fromBase64, startSending } from '../../media/voice.js'
import {
  openCamera,
  openScreen,
  startVideo,
  createVideoPlayer,
  CAMERA,
  SCREEN
} from '../../media/camera.js'
import { shareScreen, soundShareable } from './screen.js'
import * as settings from '../../settings.js'
import { inkShared, inkStopped } from './screen-ink.js'
import * as backdrop from '../../media/backdrop.js'
import { attempt, report, safely } from '../../safe.js'
import { t } from '../../i18n.js'
import { CAMERA_ERRORS } from './lobby.js'
import { roomId, el, render, root, BAR_BUTTON } from '../call.js'
import { presentOnStage, guestsMoved } from './guests.js'
import { calls, who } from './people.js'
import { noteShape } from './stage.js'
import { screenChanged, cameraChanged } from './studio.js'
import { watchScreen, stopWatching } from './slides.js'

export let camera = null
let cameraStarting = false
let cameraTurn = 0
export let cameraTold = false
let cameraFull = false
export let video = null
let backdropStopped = false
let videoSeq = 0
export let selfView = null
export let videoPlayer = null
export let screenStream = null
let screenStarting = false
export let screenOut = null
let screenSeq = 0
export let screenView = null
export let screenPlayer = null
let screenSound = null
export let soundStream = null
let soundSeq = 0
export let soundOffered = false
export let soundPaused = false
const SOUND_BITRATE = 64000

let audioOnlyNow = false
export const audioOnly = () => audioOnlyNow
export const AUDIO_ONLY_TIP = () =>
  t('Audio only is on: no video goes out or comes in. Turn it off in More to use video.')

export function setAudioOnly(on) {
  audioOnlyNow = on
  if (on) {
    stopCamera()
    stopScreen()
  }
  guestsMoved()
  render()
}

export function backdropStats() {
  const stats = camera ? backdrop.statsOf(camera) : null
  if (!stats) return null
  return { p50: stats.p50, p95: stats.p95, level: stats.level, dropped: stats.dropped }
}

export function poorNote() {
  const poor = (calls.get(roomId) || []).find(
    (person) => !person.me && person.quality?.level === 'poor'
  )
  if (!poor) return null
  const note = el('div', 'call__note')
  const person = who(roomId, poor.key)
  const name = person.name || '#' + (person.tag || tagOf(poor.key))
  note.append(el('span', 'call__note-text', t('{name}’s connection is poor', { name })))
  if (!audioOnly()) {
    const audio = el('button', 'btn btn--sm call__note-btn', t('Switch to audio only'))
    audio.type = 'button'
    audio.addEventListener('click', () => setAudioOnly(true))
    note.append(audio)
  }
  if (camera) {
    const off = el('button', 'btn btn--sm call__note-btn', t('Turn off my camera'))
    off.type = 'button'
    off.addEventListener('click', () => {
      stopCamera()
      render()
    })
    note.append(off)
  }
  return note
}

export function mountCamera() {
  backdrop.onChange(() => {
    const stream = camera
    if (!stream || !roomId) return render()
    backdrop
      .retune(stream)
      .then((live) => {
        if (!live && stream === camera) return switchCamera()
        render()
      })
      .catch(report)
  })
  backdrop.onStatus((stream, status) => {
    if (stream !== camera) return
    if (status.status === 'failed' || status.status === 'slow') {
      stopCamera()
      backdropStopped = true
      render()
      toast(t('Your camera went off: the background effect couldn’t keep up.'))
      return
    }
    render()
  })
}

export function mountSound() {
  soundShareable()
    .then((yes) => (soundOffered = yes))
    .catch(report)
}

export function sharingSound() {
  return screenSound !== null
}

export function pauseSound(paused) {
  soundPaused = paused
  screenSound?.setPaused(paused)
}

export function mountVideo() {
  bus.on('video', (message) => {
    if (message.roomId !== roomId) return
    const target = message.track === 'screen' ? screenPlayer : videoPlayer
    attempt(() => target?.push(message.from, message.seq, message.key, fromBase64(message.data)))
  })
  bus.on('keyframe', ({ roomId: id, track }) => {
    if (id !== roomId) return
    if (track === 'screen') screenOut?.requestKeyframe()
    else video?.requestKeyframe()
  })
}

export function startPlayers(id) {
  videoPlayer = createVideoPlayer((from) => bus.send('keyframe', { roomId: id, from }))
  screenPlayer = createVideoPlayer(
    (from) => bus.send('keyframe', { roomId: id, from, track: 'screen' }),
    {
      className: 'call__video call__video--screen',
      onSize: (from, w, h) => noteShape('screen:' + from, w, h)
    }
  )
}

export function closePlayers() {
  attempt(() => videoPlayer?.close())
  videoPlayer = null
  attempt(() => screenPlayer?.close())
  screenPlayer = null
}

async function toggleCamera(button) {
  if (cameraStarting) return
  if (camera || cameraTold) {
    stopCamera()
    render()
    return
  }
  if (audioOnly()) return button ? showTip(button, AUDIO_ONLY_TIP()) : toast(AUDIO_ONLY_TIP())
  if (backdropStopped) {
    backdropStopped = false
    backdrop.save({ mode: 'off' })
  }
  cameraStarting = true
  const turn = ++cameraTurn
  try {
    const stream = await openCamera({ still: cameraFull })
    // left while macOS was asking, or a newer camera started: never a second encoder
    if (roomId && turn === cameraTurn) startCamera(stream)
    else for (const track of stream.getTracks()) track.stop()
  } catch (err) {
    if (turn === cameraTurn) {
      const why = CAMERA_ERRORS[err.name] || t("Couldn't open the camera.")
      if (button) showTip(button, why)
      else toast(why)
    }
  } finally {
    cameraStarting = false
  }
  render()
  root.querySelector('.call__camera')?.focus()
}

export function startCamera(stream) {
  cameraTurn++
  if (audioOnly()) return dropCamera(stream)
  const [track] = stream.getVideoTracks()
  if (track?.readyState === 'ended') {
    dropCamera(stream)
    toast(t('The camera went away. Plug it back in, or pick another one.'))
    return
  }
  const effect = backdrop.statusOf(stream)?.status
  if (effect === 'failed' || effect === 'slow') {
    dropCamera(stream)
    backdropStopped = true
    toast(t('Your camera went off: the background effect couldn’t keep up.'))
    return
  }
  camera = stream
  selfView = el('video', 'call__video call__video--self')
  selfView.muted = true
  selfView.playsInline = true
  selfView.autoplay = true
  selfView.srcObject = stream
  try {
    video = startVideo(stream, sendVideoFrame, CAMERA, { onBroken: showCameraBroken })
  } catch (err) {
    report(err)
    dropCamera(stream)
    toast(t("Couldn't open the camera."))
    return
  }
  if (!cameraTold) bus.send('camera', { roomId, on: true })
  cameraTold = true
  backdropStopped = false
  attempt(cameraChanged)
  const source = backdrop.effectOf(stream)?.source || track
  source?.addEventListener('ended', () => {
    if (camera !== stream) return
    stopCamera()
    render()
    toast(t('The camera went away. Plug it back in, or pick another one.'))
  })
}

export function backdropNote() {
  if (!backdropStopped || camera) return null
  const note = el('div', 'call__note call__note--backdrop')
  note.setAttribute('role', 'alert')
  note.append(
    icon('videoOff'),
    el(
      'span',
      'call__note-text',
      t(
        'Your camera went off: the background effect couldn’t keep up on this computer. Nothing went out without it.'
      )
    )
  )
  const again = el('button', 'btn btn--sm call__note-btn', t('Turn on camera without the effect'))
  again.type = 'button'
  again.addEventListener('click', () => {
    backdropStopped = false
    backdrop.save({ mode: 'off' })
    toggleCamera(root.querySelector('.call__camera')).catch(report)
  })
  const dismiss = el('button', 'btn btn--sm btn--quiet call__note-btn', t('Dismiss'))
  dismiss.type = 'button'
  dismiss.addEventListener('click', () => {
    backdropStopped = false
    render()
  })
  note.append(again, dismiss)
  return note
}

function dropCamera(stream) {
  for (const track of stream.getTracks()) track.stop()
  camera = null
  selfView = null
  video = null
  attempt(cameraChanged)
  if (cameraTold && roomId) bus.send('camera', { roomId, on: false })
  cameraTold = false
}

function showCameraBroken() {
  if (!camera) return
  stopCamera()
  render()
  toast(t('Your camera stopped sending. Turn it on again.'))
}

export function stopCamera({ tell = true } = {}) {
  cameraTurn++
  if (video) video.stop()
  video = null
  const stopping = camera
  camera = null
  attempt(cameraChanged) // its take stops before its track
  if (stopping) for (const track of stopping.getTracks()) track.stop()
  selfView = null
  if (cameraTold && tell && roomId) bus.send('camera', { roomId, on: false })
  cameraTold = false
}

export async function switchCamera() {
  if (!camera && !cameraTold) return // cameraTold alone: a switch is opening, and this one replaces it
  if (video) video.stop()
  video = null
  if (camera) for (const track of camera.getTracks()) track.stop()
  camera = null
  const turn = ++cameraTurn
  try {
    const stream = await openCamera({ still: cameraFull })
    if (roomId && turn === cameraTurn) startCamera(stream)
    else for (const track of stream.getTracks()) track.stop()
  } catch (err) {
    if (turn !== cameraTurn) return
    stopCamera()
    toast(CAMERA_ERRORS[err.name] || t("Couldn't open that camera."))
  }
  render()
}

export async function fullCamera(on) {
  if (cameraFull === on) return
  cameraFull = on
  if (roomId) await switchCamera()
}

function sendVideoFrame(bytes, key) {
  if (!roomId) return
  videoSeq = (videoSeq + 1) >>> 0
  bus.send('video', { roomId, seq: videoSeq, at: Date.now() >>> 0, key, data: toBase64(bytes) })
}

export async function toggleScreen(button) {
  if (screenStarting) return
  if (screenStream) {
    stopScreen()
    render()
    return
  }
  screenStarting = true
  try {
    const sound = settings.get('shareSound') === true && (await soundShareable())
    const stream = await shareScreen(openScreen, { sound })
    if (!stream) return
    if (roomId && !audioOnly()) startScreen(stream, sound)
    else for (const track of stream.getTracks()) track.stop()
  } catch (err) {
    showTip(button, t("Couldn't share the screen: {reason}", { reason: err.message || err.name }))
  } finally {
    screenStarting = false
  }
  render()
  root.querySelector('.call__share')?.focus()
}

function startScreen(stream, sound) {
  screenStream = stream
  screenView = el('video', 'call__video call__video--screen')
  screenView.muted = true
  screenView.playsInline = true
  screenView.autoplay = true
  screenView.srcObject = stream
  const view = screenView
  const sized = safely(() => {
    const me = getMe()
    if (me && screenView === view) noteShape('screen:' + me.key, view.videoWidth, view.videoHeight)
  })
  view.addEventListener('loadedmetadata', sized)
  view.addEventListener('resize', sized)
  try {
    screenOut = startVideo(stream, sendScreenFrame, SCREEN, { onBroken: showScreenBroken })
  } catch (err) {
    report(err)
    for (const track of stream.getTracks()) track.stop()
    screenStream = null
    screenView = null
    screenOut = null
    toast(t("Couldn't share the screen: {reason}", { reason: err.message || err.name }))
    return
  }
  bus.send('screen', { roomId, on: true })
  privacy.setSharing(true)
  inkShared(stream, () => screenStream === stream).catch(report)
  if (sound) startSound(stream).catch(report)
  const me = getMe()
  if (me) presentOnStage(me.key)
  attempt(screenChanged)
  const track = stream.getVideoTracks()[0]
  if (track) attempt(() => watchScreen(track))
  track?.addEventListener('ended', () => {
    if (screenStream !== stream) return
    stopScreen()
    render()
  })
}

async function startSound(stream) {
  const [track] = stream.getAudioTracks()
  if (!track) return toast(t('No sound came with the screen, so only the screen is shared.'))
  if (track.getSettings().deviceId !== 'loopbackWithoutChrome') {
    track.stop()
    toast(
      t('This computer can’t share its sound without the call in it, so only the screen is shared.')
    )
    return
  }
  soundPaused = false
  const sound = new window.MediaStream([track])
  let sending = null
  try {
    sending = await startSending(sound, sendSound, {
      bitrate: SOUND_BITRATE,
      mixed: true,
      onBroken: soundBroken
    })
  } catch (err) {
    report(err)
    return soundBroken()
  }
  if (screenStream !== stream) return sending.stop()
  screenSound = sending
  soundStream = sound
  track.addEventListener('ended', () => screenSound === sending && soundBroken())
}

function soundBroken() {
  stopSound()
  render()
  toast(t('The sound of your screen stopped going out. Share the screen again to send it.'))
}

function stopSound() {
  screenSound?.stop()
  screenSound = null
  soundStream = null
}

function sendSound(bytes, frame) {
  if (!roomId) return
  const seq = frame?.seq ?? (soundSeq = (soundSeq + 1) >>> 0)
  const at = frame?.at ?? Date.now() >>> 0
  bus.send('screen-audio', { roomId, seq, at, data: toBase64(bytes) })
}

function showScreenBroken() {
  if (!screenStream) return
  stopScreen()
  render()
  toast(t('Your screen share stopped working. Share it again.'))
}

export function stopScreen({ tell = true } = {}) {
  if (screenOut) screenOut.stop()
  screenOut = null
  attempt(stopSound)
  attempt(inkStopped)
  const was = !!screenStream
  const stopping = screenStream
  screenStream = null
  stopWatching()
  attempt(screenChanged) // its take stops before its track
  if (stopping) for (const track of stopping.getTracks()) track.stop()
  screenView = null
  privacy.setSharing(false)
  if (was && tell && roomId) bus.send('screen', { roomId, on: false })
}

function sendScreenFrame(bytes, key) {
  if (!roomId) return
  screenSeq = (screenSeq + 1) >>> 0
  bus.send('video', {
    roomId,
    seq: screenSeq,
    at: Date.now() >>> 0,
    key,
    track: 'screen',
    data: toBase64(bytes)
  })
}

export function cameraButton(className = BAR_BUTTON + ' call__camera') {
  const on = !!camera || cameraTold
  const button = el('button', className + (on ? '' : ' is-muted'))
  button.type = 'button'
  button.setAttribute('aria-pressed', String(!on))
  button.setAttribute('aria-label', on ? t('Turn off camera') : t('Turn on camera'))
  button.title = button.getAttribute('aria-label')
  if (audioOnly()) {
    button.setAttribute('aria-disabled', 'true')
    button.title = AUDIO_ONLY_TIP()
  }
  button.append(icon(on ? 'video' : 'videoOff'))
  button.addEventListener('click', () => toggleCamera(button))
  return button
}
