// The devices a call uses: microphone, camera and speaker, picked in Settings → Audio & video,
// before joining a call or from the call's controls, and remembered in the device's settings.
// The picked microphone and camera are asked for exactly, and one that went away (unplugged)
// gives way to the system's default: openMicStream and openCameraStream.
// Never `ideal` for a device: Electron 40's Chromium takes it as a hint and opens the system's
// default instead (a picked MacBook Pro Microphone, or a virtual one, came back as "Default -
// AirPods"; `exact` gave the one picked).
import * as settings from '../settings.js'
import { t, liveWords } from '../i18n.js'

// MediaDeviceInfo.kind -> the setting that remembers the choice ('' is the system default)
export const KINDS = { audioinput: 'micId', videoinput: 'cameraId', audiooutput: 'speakerId' }

const NAMES = liveWords(() => ({
  audioinput: t('Microphone'),
  videoinput: t('Camera'),
  audiooutput: t('Speaker')
}))

// Cameras that are software, not a lens: Chromium can list them before the Mac's own camera
// and open them as "the default"
const VIRTUAL = /virtual|obs|snap camera|mmhmm|camo|ndi|droidcam|manycam|epoccam|iriun|xsplit/i

// { audioinput: [{ id, label }], videoinput: [...], audiooutput: [...] }, the system default
// first. Labels are empty until the app may use the microphone or camera, so those get a
// plain name instead
export async function listDevices() {
  const lists = { audioinput: [], videoinput: [], audiooutput: [] }
  for (const device of await navigator.mediaDevices.enumerateDevices()) {
    const list = lists[device.kind]
    if (!list || device.deviceId === 'communications') continue
    const id = device.deviceId === 'default' ? '' : device.deviceId
    if (list.some((item) => item.id === id)) continue
    const label =
      device.label.replace(/^Default - /, '') || NAMES[device.kind] + ' ' + (list.length + 1)
    list.push({ id, label: id === '' ? t('System default ({device})', { device: label }) : label })
  }
  for (const kind of Object.keys(lists)) {
    if (!lists[kind].some((item) => item.id === '') && kind !== 'videoinput') {
      lists[kind].unshift({ id: '', label: t('System default') })
    }
  }
  // Real cameras first, so the one shown when none was picked is the one that opens
  lists.videoinput.sort((a, b) => VIRTUAL.test(a.label) - VIRTUAL.test(b.label))
  return lists
}

// The remembered device of a kind, '' for the system default
export function chosen(kind) {
  return settings.get(KINDS[kind]) || ''
}

export function choose(kind, id) {
  settings.set(KINDS[kind], id || '')
}

// What getUserMedia gets for the microphone: the chosen one, exactly (`picked` false: the
// system's default), with Chromium's echo cancellation, noise suppression and gain control
export function audioConstraints(picked = true) {
  const id = picked ? chosen('audioinput') : ''
  return {
    ...(id ? { deviceId: { exact: id } } : {}),
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true
  }
}

// Whether getUserMedia refused because a device asked for exactly isn't there
function gone(err) {
  return err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError'
}

// getUserMedia with the picked microphone (constraintsOf gets the audio constraints); one that
// went away gives way to the system's default
async function withMic(constraintsOf) {
  try {
    return await navigator.mediaDevices.getUserMedia(constraintsOf(audioConstraints()))
  } catch (err) {
    if (!chosen('audioinput') || !gone(err)) throw err
    return navigator.mediaDevices.getUserMedia(constraintsOf(audioConstraints(false)))
  }
}

// Opens the microphone alone (a call, a voice message). Rejects like getUserMedia
export function openMicStream() {
  return withMic((audio) => ({ audio }))
}

// The camera's shape: 640×360 at up to 24 frames a second, what a call sends. A photo (still)
// is one frame kept whole, so it asks for as much as 1920×1080
function videoShape(still = false) {
  return still
    ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 24, max: 30 } }
    : { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } }
}

// Opens the camera (and the microphone too, with audio) for a call, a video message, a photo
// (still: bigger) or a preview. The camera that was picked is asked for exactly; if it went
// away, the default opens instead. That default can be a virtual camera (OBS, Snap Camera…)
// Chromium lists before the Mac's own: then the first real camera takes its place, so the one
// that opens is the one the pickers show, and macOS's green light comes on
export async function openCameraStream({ audio = false, still = false } = {}) {
  const id = chosen('videoinput')
  const shape = videoShape(still)
  const open = (video) =>
    audio
      ? withMic((mic) => ({ video, audio: mic }))
      : navigator.mediaDevices.getUserMedia({ video, audio: false })
  if (id) {
    try {
      return await open({ ...shape, deviceId: { exact: id } })
    } catch (err) {
      if (!gone(err)) throw err
    }
  }
  const stream = await open(shape)
  const [track] = stream.getVideoTracks()
  if (!track || !VIRTUAL.test(track.label)) return stream
  // A list that won't come leaves the virtual one: never a stream open that nobody holds
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
  const real = devices.find(
    (device) => device.kind === 'videoinput' && device.label && !VIRTUAL.test(device.label)
  )
  if (!real) return stream // only virtual cameras here
  try {
    const better = await navigator.mediaDevices.getUserMedia({
      video: { ...shape, deviceId: { exact: real.deviceId } }
    })
    track.stop()
    stream.removeTrack(track)
    stream.addTrack(better.getVideoTracks()[0])
  } catch {} // the real one is busy: the virtual one it is
  return stream
}

// A stream a background effect draws (media/backdrop.js) reads the camera's track, which is the
// one that knows its device
const sources = new WeakMap()
export function setSourceOf(stream, track) {
  sources.set(stream, track)
}

// The camera a stream is using, for the pickers to show
export function cameraOf(stream) {
  if (!stream) return ''
  const track = sources.get(stream) || stream.getVideoTracks()[0]
  return track?.getSettings().deviceId || ''
}

// Plays an AudioContext through the chosen speaker, where Chromium can pick one
export async function useSpeaker(context) {
  const id = chosen('audiooutput')
  if (!context.setSinkId) return
  try {
    await context.setSinkId(id)
  } catch (err) {
    // The context went away with the window (the app is closing): the default plays
    // instead, and that is not worth an error
    if (context.state === 'closed' || /going away/i.test(err.message)) return
    console.error('speaker:', err.message)
  }
}

// Called when a device is plugged in or out. Returns a function that stops listening
export function onDevicesChange(fn) {
  navigator.mediaDevices.addEventListener('devicechange', fn)
  return () => navigator.mediaDevices.removeEventListener('devicechange', fn)
}
