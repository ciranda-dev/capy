// Your camera and your shared screen going out, everyone else's coming in, and the notes about
// them over the stage
import * as bus from '../../bus.js'
import * as privacy from '../../privacy.js'
import { getMe, tagOf } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { toast } from '../../ui/toast.js'
import { toBase64, fromBase64 } from '../../media/voice.js'
import {
  openCamera,
  openScreen,
  startVideo,
  createVideoPlayer,
  CAMERA,
  SCREEN
} from '../../media/camera.js'
import { shareScreen } from './screen.js'
import * as backdrop from '../../media/backdrop.js'
import { attempt, report, safely } from '../../safe.js'
import { t } from '../../i18n.js'
import { CAMERA_ERRORS } from './lobby.js'
import { roomId, el, render, root, BAR_BUTTON } from '../call.js'
import { presentOnStage } from './guests.js'
import { calls, who } from './people.js'
import { noteShape } from './stage.js'

export let camera = null // your camera's stream while it's on
let cameraStarting = false // the camera button's open on its way
// bumped by every start and stop, so an open that comes back too late lets its own stream go
let cameraTurn = 0
let cameraTold = false // the others were told your camera is on, and not yet that it's off
export let video = null // your camera going out: { requestKeyframe, stop }
// the background effect stopped your camera: the note above the bar says so until dismissed
let backdropStopped = false
let videoSeq = 0
export let selfView = null // the <video> on your tile
export let videoPlayer = null // everyone else's camera while you're in the call
export let screenStream = null // the screen or window you share
let screenStarting = false
export let screenOut = null // your share going out: { requestKeyframe, stop }
let screenSeq = 0
export let screenView = null // the <video> on your "You're presenting" tile
export let screenPlayer = null // everyone else's shared screen while you're in the call

// counts and milliseconds for the call log, never a picture
export function backdropStats() {
  const stats = camera ? backdrop.statsOf(camera) : null
  if (!stats) return null
  return { p50: stats.p50, p95: stats.p95, level: stats.level, dropped: stats.dropped }
}

// A poor connection: your camera is what eats the link, so the note offers to turn it off
export function poorNote() {
  const poor = (calls.get(roomId) || []).find(
    (person) => !person.me && person.quality?.level === 'poor'
  )
  if (!poor) return null
  const note = el('div', 'call__note')
  const person = who(roomId, poor.key)
  const name = person.name || '#' + (person.tag || tagOf(poor.key))
  note.append(el('span', 'call__note-text', t('{name}’s connection is poor', { name })))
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
  // A new Background pick: the effect takes it live, or the camera opens again through it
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
    // Fail closed: nothing of the camera ever goes out without the effect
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

export function mountVideo() {
  bus.on('video', (message) => {
    if (message.roomId !== roomId) return
    const target = message.track === 'screen' ? screenPlayer : videoPlayer
    attempt(() => target?.push(message.from, message.seq, message.key, fromBase64(message.data)))
  })
  // Someone lost a frame of yours: the next one of that track is a keyframe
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

// Off also while a switch opens the next camera, which then lets its stream go
async function toggleCamera(button) {
  if (cameraStarting) return
  if (camera || cameraTold) {
    stopCamera()
    render()
    return
  }
  // after the background effect stopped it, the camera comes back without the effect
  if (backdropStopped) {
    backdropStopped = false
    backdrop.save({ mode: 'off' })
  }
  cameraStarting = true
  const turn = ++cameraTurn
  try {
    const stream = await openCamera()
    // left while macOS was asking, or another camera started meanwhile: never a second encoder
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

// The others are told the camera is on, unless they were already (one camera replacing another)
export function startCamera(stream) {
  cameraTurn++
  const [track] = stream.getVideoTracks()
  // gone before it got here, its 'ended' already fired: it would stay on with nothing going out
  if (track?.readyState === 'ended') {
    dropCamera(stream)
    toast(t('The camera went away. Plug it back in, or pick another one.'))
    return
  }
  // an effect that already failed in the lobby: fail closed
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
    // No encoder for it: the camera is let go, not left lit with nothing going out
    report(err)
    dropCamera(stream)
    toast(t("Couldn't open the camera."))
    return
  }
  if (!cameraTold) bus.send('camera', { roomId, on: true })
  cameraTold = true
  backdropStopped = false
  // unplugged or taken by the system; with an effect, its source track says so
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

// Switching cameras, the others were told it stayed on: they hear it went off, or keep its picture
function dropCamera(stream) {
  for (const track of stream.getTracks()) track.stop()
  camera = null
  selfView = null
  video = null
  if (cameraTold && roomId) bus.send('camera', { roomId, on: false })
  cameraTold = false
}

// The encoder gave up: the camera goes off, so it can be turned on again
function showCameraBroken() {
  if (!camera) return
  stopCamera()
  render()
  toast(t('Your camera stopped sending. Turn it on again.'))
}

// tell: say so to the worker, also mid-switch, with no camera yet but the others told it's on
export function stopCamera({ tell = true } = {}) {
  cameraTurn++ // a camera still opening lets its stream go
  if (video) video.stop()
  video = null
  if (camera) for (const track of camera.getTracks()) track.stop() // the green dot goes off
  camera = null
  selfView = null
  if (cameraTold && tell && roomId) bus.send('camera', { roomId, on: false })
  cameraTold = false
}

// The new camera takes over without turning it off for others; whatever starts or stops the
// camera while it opens wins, and the switch lets its stream go
export async function switchCamera() {
  if (!camera) return
  if (video) video.stop()
  video = null
  for (const track of camera.getTracks()) track.stop()
  camera = null
  const turn = ++cameraTurn
  try {
    const stream = await openCamera()
    if (roomId && turn === cameraTurn) startCamera(stream)
    else for (const track of stream.getTracks()) track.stop()
  } catch (err) {
    if (turn !== cameraTurn) return
    stopCamera() // the others were told it stayed on: they hear it's off
    toast(CAMERA_ERRORS[err.name] || t("Couldn't open that camera."))
  }
  render()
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
    const stream = await shareScreen(openScreen)
    if (!stream) return
    if (roomId) startScreen(stream)
    else for (const track of stream.getTracks()) track.stop() // left while picking
  } catch (err) {
    showTip(button, t("Couldn't share the screen: {reason}", { reason: err.message || err.name }))
  } finally {
    screenStarting = false
  }
  render()
  root.querySelector('.call__share')?.focus()
}

function startScreen(stream) {
  screenStream = stream
  screenView = el('video', 'call__video call__video--screen')
  screenView.muted = true
  screenView.playsInline = true
  screenView.autoplay = true
  screenView.srcObject = stream
  // your own share's shape (resize fires when a shared window changes)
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
  // sharing your screen can hide what is said, if the privacy screen says so
  privacy.setSharing(true)
  const me = getMe()
  if (me) presentOnStage(me.key)
  // Stopped from outside (the window closed, macOS took it back)
  stream.getVideoTracks()[0]?.addEventListener('ended', () => {
    if (screenStream !== stream) return
    stopScreen()
    render()
  })
}

// The encoder gave up: the share stops, so it can be started again
function showScreenBroken() {
  if (!screenStream) return
  stopScreen()
  render()
  toast(t('Your screen share stopped working. Share it again.'))
}

export function stopScreen({ tell = true } = {}) {
  if (screenOut) screenOut.stop()
  screenOut = null
  const was = !!screenStream
  if (screenStream) for (const track of screenStream.getTracks()) track.stop()
  screenStream = null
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

export function cameraButton() {
  const on = !!camera || cameraTold // still on while a switch opens the next camera
  const button = el('button', BAR_BUTTON + ' call__camera' + (on ? '' : ' is-muted'))
  button.type = 'button'
  button.setAttribute('aria-pressed', String(!on))
  button.setAttribute('aria-label', on ? t('Turn off camera') : t('Turn on camera'))
  button.title = button.getAttribute('aria-label')
  button.append(icon(on ? 'video' : 'videoOff'))
  button.addEventListener('click', () => toggleCamera(button))
  return button
}
