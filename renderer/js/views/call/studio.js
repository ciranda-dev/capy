import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { getMe, tagOf } from '../../me.js'
import { toast } from '../../ui/toast.js'
import { attempt, listOf, report } from '../../safe.js'
import { sendFiles, onShared, onSendFailed } from '../chat/files.js'
import { rooms, nameOf } from '../chat/state.js'
import { pipe, offerLater, discard } from './record.js'
import { takeMime, isTake } from './record-model.js'

const BITS = { camera: 8000000, screen: 4000000 }
const AUDIO_BITS = 192000
const LISTEN_MS = 100

const hosting = new Map()
let session = null
const takes = new Map()
const sending = new Set()
const fetched = new Set()
let call = null
let changed = () => {}

export function mountStudio({ onChange, ...sources }) {
  changed = onChange
  call = sources
}

export function studioIn(roomId) {
  return hosting.get(roomId) || null
}

export function studioHost() {
  return session?.host || null
}

export function startStudio(roomId) {
  if (hosting.has(roomId)) return
  hosting.set(roomId, 'starting')
  changed()
  bus.send('studio-start', { roomId })
}

export function stopStudio(roomId) {
  if (!hosting.has(roomId)) return
  hosting.delete(roomId)
  bus.send('studio-stop', { roomId })
  if (session?.host === getMe()?.key) leaveStudio()
  changed()
}

bus.on('studio', ({ roomId, on }) => {
  const me = getMe()
  if (on && hosting.has(roomId)) {
    hosting.set(roomId, 'on')
    if (me) joinStudio(roomId, me.key)
  } else if (!on) {
    hosting.delete(roomId)
    if (session?.roomId === roomId && session.host === me?.key) leaveStudio()
  }
  changed()
})

export async function joinStudio(roomId, host) {
  if (session?.host === host) return
  for (const source of takes.keys()) stopTake(source) // takes for another host start again for this one
  const mine = { roomId, host }
  session = mine
  changed()
  await call.fullCamera(true).catch(report)
  if (session !== mine) return
  startTake('camera')
  if (call.screen()) startTake('screen')
}

export function leaveStudio() {
  if (!session) return
  session = null
  for (const source of takes.keys()) stopTake(source)
  call.fullCamera(false).catch(report)
  changed()
}

export function endStudio() {
  hosting.clear()
  leaveStudio()
}

export function screenChanged() {
  if (!session) return
  if (call.screen()) startTake('screen')
  else stopTake('screen')
}

export function cameraChanged() {
  stopTake('camera')
}

function startTake(source) {
  if (!session || session.full || takes.has(source)) return
  const { roomId, host } = session
  takes.set(source, { roomId, host, source, state: 'starting' })
  bus.send('recording-start', { roomId, name: call.name(source), source, host })
}

function stopTake(source) {
  const take = takes.get(source)
  if (!take || take.state === 'stopping') return
  if (take.state === 'starting') take.cancelled = true
  else take.recorder.stop()
  take.state = 'stopping'
}

function takeOf(id) {
  return [...takes.values()].find((take) => take.id === id) || null
}

function forget(id) {
  const take = takeOf(id)
  if (!take) return
  takes.delete(take.source)
  // shared again, or the camera changed, while its last take was ending
  if (take.source === 'screen') screenChanged()
  else startTake('camera')
  changed()
}

bus.on('recording-started', ({ roomId, id, source }) => {
  if (!isTake({ source })) return
  const take = takes.get(source)
  // asked by the page before a reload, after this one attached: nothing records it here
  if (!take || take.roomId !== roomId || take.id) return bus.send('recording-end', { roomId, id })
  take.id = id
  if (take.cancelled) return bus.send('recording-discard', { roomId, id })
  try {
    begin(take)
    take.state = 'on'
  } catch (err) {
    report(err)
    takes.delete(source)
    bus.send('recording-discard', { roomId, id })
    toast(t('This computer can’t record your side.'))
  }
  changed()
})

bus.on('recording-full', ({ id }) => {
  const take = takeOf(id)
  if (!take) return
  if (session) session.full = true
  stopTake(take.source)
  toast(t('The disk is almost full, so your studio recording stopped.'))
})

bus.on('recording-discarded', ({ id }) => forget(id))

bus.on('recording-ended', (recording) => {
  if (!isTake(recording)) return
  forget(recording.id)
  deliver(recording)
})

bus.on('recordings', ({ recordings }) => {
  for (const recording of listOf(recordings)) {
    if (isTake(recording) && !takeOf(recording.id)) deliver(recording)
  }
})

bus.on('error', ({ request, roomId, message, id, source }) => {
  if (request === 'studio-start' && hosting.get(roomId) === 'starting') {
    hosting.delete(roomId)
    changed()
    toast(message ? t(String(message)) : t('Couldn’t start the studio recording.'))
  } else if (request === 'recording-start') {
    const take = takes.get(source)
    if (!take || take.roomId !== roomId || take.id) return
    takes.delete(source)
    changed()
    toast(message ? t(String(message)) : t('Couldn’t start the studio recording.'))
  } else if (request === 'recording-end' && takeOf(id)) {
    forget(id)
    toast(t('Couldn’t stop recording.'))
    bus.send('get-recordings')
  } else if (request === 'recording-discard') {
    forget(id)
  }
})

for (const type of ['messages', 'messages-changed']) {
  bus.on(type, ({ roomId, messages }) => {
    for (const message of listOf(messages)) {
      if (message?.studio?.host !== getMe()?.key || message.mine || !message.files?.[0]?.big) {
        continue
      }
      if (fetched.has(message.id)) continue
      fetched.add(message.id)
      bus.send('big-download', { roomId, messageId: message.id })
    }
  })
}

function deliver(recording) {
  if (recording.host === getMe()?.key) offerLater(recording)
  else sendToHost(recording)
}

function sendToHost(recording) {
  const { id, roomId, path, name, size, host, callId, source, offset } = recording
  if (sending.has(id)) return
  sending.add(id)
  const room = rooms.get(roomId)
  const to = room ? nameOf(room, host) : tagOf(host)
  const ours = ({ items }) => listOf(items).some((item) => item.path === path)
  const done = () => {
    offShared()
    offFailed()
    sending.delete(id)
  }
  const offShared = onShared((job) => {
    if (!ours(job)) return
    done()
    discard(recording)
  })
  const offFailed = onSendFailed((job) => {
    if (!ours(job)) return
    done()
    toast(
      t('Couldn’t send your studio recording to {name}. Capy tries again the next time it opens.', {
        name: to
      })
    )
  })
  sendFiles({ id: roomId }, [{ path, name, size, type: 'video/webm' }], '', {
    studio: { host, callId, source, offset }
  })
  toast(t('Sending your studio recording to {name}', { name: to }))
}

function begin(take) {
  const stream = take.source === 'screen' ? call.screen() : call.camera()
  const video = stream?.getVideoTracks().find((track) => track.readyState === 'live') || null
  const audio = take.source === 'camera'
  const mime = takeMime((type) => window.MediaRecorder.isTypeSupported(type), {
    video: !!video,
    audio
  })
  if (!mime) throw new Error('No recording format')
  const tracks = video ? [video] : []
  let sound = null
  let timer = null
  if (audio) {
    sound = new window.AudioContext()
    const mix = sound.createMediaStreamDestination()
    let heard = null
    let node = null
    const listen = () => {
      const voice = call.voice()
      const next = voice?.getAudioTracks().length ? voice : null
      if (next === heard) return
      node?.disconnect()
      node = next ? sound.createMediaStreamSource(next) : null
      node?.connect(mix)
      heard = next
    }
    listen()
    timer = setInterval(() => attempt(listen), LISTEN_MS)
    tracks.push(...mix.stream.getAudioTracks())
  }
  const stop = () => {
    clearInterval(timer)
    sound?.close().catch(() => {})
  }
  try {
    const recorder = new window.MediaRecorder(new window.MediaStream(tracks), {
      mimeType: mime,
      videoBitsPerSecond: BITS[take.source],
      audioBitsPerSecond: AUDIO_BITS
    })
    pipe(recorder, take, stop)
    take.recorder = recorder
  } catch (err) {
    stop()
    throw err
  }
}
