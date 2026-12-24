// never `ideal` for a device: Electron's Chromium then opens the system default instead of the pick
import * as settings from '../settings.js'
import { t, liveWords } from '../i18n.js'
import { report } from '../safe.js'

export const KINDS = { audioinput: 'micId', videoinput: 'cameraId', audiooutput: 'speakerId' }

const NAMES = liveWords(() => ({
  audioinput: t('Microphone'),
  videoinput: t('Camera'),
  audiooutput: t('Speaker')
}))

const VIRTUAL = /virtual|obs|snap camera|mmhmm|camo|ndi|droidcam|manycam|epoccam|iriun|xsplit/i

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
  lists.videoinput.sort((a, b) => VIRTUAL.test(a.label) - VIRTUAL.test(b.label))
  return lists
}

export function chosen(kind) {
  return settings.get(KINDS[kind]) || ''
}

export function choose(kind, id) {
  settings.set(KINDS[kind], id || '')
}

export function audioConstraints(picked = true) {
  const id = picked ? chosen('audioinput') : ''
  return {
    ...(id ? { deviceId: { exact: id } } : {}),
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true
  }
}

function gone(err) {
  return err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError'
}

async function withMic(constraintsOf) {
  try {
    return await navigator.mediaDevices.getUserMedia(constraintsOf(audioConstraints()))
  } catch (err) {
    if (!chosen('audioinput') || !gone(err)) throw err
    return navigator.mediaDevices.getUserMedia(constraintsOf(audioConstraints(false)))
  }
}

async function allow(kinds) {
  const refused = await window.bridge?.mediaAccess?.(kinds).catch((err) => {
    report(err)
    return null
  })
  if (!refused) return
  const err = refused.restricted
    ? new DOMException(
        'Turned off on this Mac by its administrator or Screen Time',
        'SecurityError'
      )
    : new DOMException('Refused in System Settings', 'NotAllowedError')
  err.device = refused.kind
  throw err
}

export async function openMicStream() {
  await allow(['microphone'])
  return withMic((audio) => ({ audio }))
}

function videoShape(still = false) {
  return still
    ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 24, max: 30 } }
    : { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } }
}

export async function openCameraStream({ audio = false, still = false } = {}) {
  await allow(audio ? ['camera', 'microphone'] : ['camera'])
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
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
  const real = devices.find(
    (device) => device.kind === 'videoinput' && device.label && !VIRTUAL.test(device.label)
  )
  if (!real) return stream
  try {
    const better = await navigator.mediaDevices.getUserMedia({
      video: { ...shape, deviceId: { exact: real.deviceId } }
    })
    track.stop()
    stream.removeTrack(track)
    stream.addTrack(better.getVideoTracks()[0])
  } catch {}
  return stream
}

const sources = new WeakMap()
export function setSourceOf(stream, track) {
  sources.set(stream, track)
}

export function cameraOf(stream) {
  if (!stream) return ''
  const track = sources.get(stream) || stream.getVideoTracks()[0]
  return track?.getSettings().deviceId || ''
}

export async function useSpeaker(context) {
  const id = chosen('audiooutput')
  if (!context.setSinkId) return
  try {
    await context.setSinkId(id)
  } catch (err) {
    if (context.state === 'closed' || /going away/i.test(err.message)) return
    console.error('speaker:', err.message)
  }
}

export function onDevicesChange(fn) {
  navigator.mediaDevices.addEventListener('devicechange', fn)
  return () => navigator.mediaDevices.removeEventListener('devicechange', fn)
}
