// Recording a call from this window: what it shows of the call drawn on a canvas, every voice it
// plays mixed with your mic, MediaRecorder's pieces handed to the worker as they come (it writes
// them to disk, capy-worker's recordings.js). Stop asks where it goes: this computer, the room, or
// nowhere. Also the room's rule of who may record, as the worker says it. A worker that doesn't
// know any of it answers nothing, so no rule is ever known and nothing here shows.
import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { onMe } from '../../me.js'
import { toast } from '../../ui/toast.js'
import { toBase64 } from '../../media/base64.js'
import { attempt, listOf, report } from '../../safe.js'
import { h } from '../chat/dom.js'
import { Modal, modalHead, modalActions } from '../chat/modal.js'
import { sendFiles, onShared } from '../chat/files.js'
import { sizeOf } from '../chat/incoming.js'
import { pickMime, layoutTiles, ruleOf, refused } from './record-model.js'

const WIDTH = 1280
const HEIGHT = 720
const FPS = 15
const PIECE_MS = 1000
const VIDEO_BITS = 1500000

const rules = new Map() // room id -> { who, mayRecord, mayChange }
const ruleListeners = new Set()
const asked = new Set() // rooms whose rule was asked for
let current = null // the recording of this window, from its start to the worker's 'recording-ended'
let listedFor = null // who the leftovers were asked for
let changed = () => {}

export function ruleFor(roomId) {
  return rules.get(roomId) || null
}

export function onRule(fn) {
  ruleListeners.add(fn)
  return () => ruleListeners.delete(fn)
}

export function setRule(roomId, who) {
  bus.send('set-recording-rule', { roomId, who })
}

// 'starting', 'on', 'stopping' or null, for the room's Record button
export function recordingIn(roomId) {
  if (!current || current.roomId !== roomId) return null
  return current.state
}

// onChange(): this window's recording started, stopped or failed
export function mountRecording({ onChange }) {
  changed = onChange
}

bus.on('rooms', ({ rooms }) => {
  for (const room of listOf(rooms)) {
    if (!room?.id || room.secure || asked.has(room.id)) continue
    asked.add(room.id)
    bus.send('get-recording-rule', { roomId: room.id })
  }
})

bus.on('recording-rule', (message) => {
  rules.set(message.roomId, ruleOf(message))
  for (const fn of ruleListeners) attempt(() => fn(message.roomId))
})

onMe((me) => {
  if (!me) {
    asked.clear()
    rules.clear()
    listedFor = null
  } else if (me.key !== listedFor) {
    listedFor = me.key
    bus.send('get-recordings')
  }
})

// scene(): [{ picture, name, main, whole }] as the stage shows it; voices(): the streams to mix
export function startRecording({ roomId, name, scene, voices }) {
  if (current) return
  current = { roomId, state: 'starting', scene, voices }
  changed()
  bus.send('recording-start', { roomId, name })
}

export function stopRecording() {
  if (!current || current.state === 'stopping') return
  if (current.state === 'starting') current.cancelled = true
  else current.recorder.stop()
  current.state = 'stopping'
  changed()
}

bus.on('recording-started', ({ roomId, id }) => {
  // asked by the page before a reload, after this one attached: nothing records it here
  if (!current || current.roomId !== roomId) return bus.send('recording-end', { roomId, id })
  if (current.id) return
  current.id = id
  if (current.cancelled) return bus.send('recording-discard', { roomId, id })
  try {
    begin(current)
    current.state = 'on'
  } catch (err) {
    report(err)
    bus.send('recording-discard', { roomId, id })
    current = null
    toast(t('This computer can’t record the call.'))
  }
  changed()
})

bus.on('recording-discarded', ({ id }) => {
  if (current?.id !== id) return
  current = null
  changed()
})

bus.on('recording-full', ({ id }) => {
  if (current?.id !== id) return
  stopRecording()
  toast(t('The disk is almost full, so the recording stopped.'))
})

bus.on('recording-ended', (recording) => {
  if (current?.id === recording.id) {
    current = null
    changed()
  }
  offer(recording)
})

bus.on('error', (message) => {
  const failed = refused(current, message)
  if (!failed) return
  current = null
  changed()
  if (failed === 'start') {
    toast(message.message ? t(String(message.message)) : t('Couldn’t start recording.'))
    return
  }
  // a disk's own error names paths: those go to the error log, never on screen
  const gone = message.message === 'Recording not found'
  if (!gone) report(new Error(String(message.message || message.request)))
  toast(gone ? t('Recording not found') : t('Couldn’t stop recording.'))
  bus.send('get-recordings') // offered again, unless it's gone
})

// Recordings a crash, a closed window or dialog, or a failed end left
bus.on('recordings', ({ recordings }) => {
  const left = listOf(recordings).filter((item) => item?.id && item.id !== current?.id)
  if (left.length === 0) return
  toast(
    left.length === 1
      ? t('A call recording is waiting for you')
      : t('{count} call recordings are waiting for you', { count: left.length }),
    { action: { label: t('Review'), run: () => offerEach(left) }, duration: 15000 }
  )
})

function offerEach(list) {
  if (list.length > 0) offer(list[0], () => offerEach(list.slice(1)))
}

function begin(recording) {
  const mime = pickMime((type) => window.MediaRecorder.isTypeSupported(type))
  if (!mime) throw new Error('No recording format')
  const sound = new window.AudioContext()
  const mix = sound.createMediaStreamDestination()
  const sources = new Map() // stream -> its node in the mix
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext('2d')
  const video = mime.startsWith('video/') ? canvas.captureStream(0).getVideoTracks()[0] : null

  const frame = () => {
    const wanted = new Set(recording.voices().filter((stream) => stream?.getAudioTracks().length))
    for (const [stream, node] of sources) {
      if (wanted.has(stream)) continue
      node.disconnect()
      sources.delete(stream)
    }
    for (const stream of wanted) {
      if (sources.has(stream)) continue
      const node = sound.createMediaStreamSource(stream)
      node.connect(mix)
      sources.set(stream, node)
    }
    if (!video) return
    drawScene(context, recording.scene())
    video.requestFrame()
  }
  frame()
  // a timer, not an animation frame: those stop in a hidden window (throttling is off in a call)
  const timer = setInterval(() => attempt(frame), 1000 / FPS)

  const tracks = [...(video ? [video] : []), ...mix.stream.getAudioTracks()]
  const recorder = new window.MediaRecorder(new window.MediaStream(tracks), {
    mimeType: mime,
    videoBitsPerSecond: VIDEO_BITS
  })
  const { roomId, id } = recording
  let chain = Promise.resolve()
  recorder.ondataavailable = ({ data }) => {
    if (!data?.size) return
    chain = chain
      .then(async () => {
        const bytes = new Uint8Array(await data.arrayBuffer())
        bus.send('recording-chunk', { roomId, id, data: toBase64(bytes) })
      })
      .catch(report)
  }
  recorder.onstop = () => {
    clearInterval(timer)
    video?.stop()
    sound.close().catch(() => {})
    chain.then(() => bus.send('recording-end', { roomId, id }))
  }
  recorder.start(PIECE_MS)
  recording.recorder = recorder
}

function drawScene(context, tiles) {
  context.fillStyle = '#111114'
  context.fillRect(0, 0, WIDTH, HEIGHT)
  const boxes = layoutTiles(tiles, WIDTH, HEIGHT)
  tiles.forEach((tile, i) => attempt(() => drawTile(context, tile, boxes[i])))
}

function drawTile(context, { picture, name, whole }, box) {
  context.save()
  context.beginPath()
  context.rect(box.x, box.y, box.w, box.h)
  context.clip()
  context.fillStyle = '#26262c'
  context.fillRect(box.x, box.y, box.w, box.h)
  const size = pictureSize(picture)
  if (size) {
    const scale = (whole ? Math.min : Math.max)(box.w / size.w, box.h / size.h)
    const w = size.w * scale
    const h = size.h * scale
    context.drawImage(picture, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h)
  } else {
    const r = Math.min(box.w, box.h) / 5
    context.fillStyle = '#4a4a56'
    context.beginPath()
    context.arc(box.x + box.w / 2, box.y + box.h / 2, r, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = '#fff'
    context.font = `600 ${Math.round(r)}px Figtree, sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const initial = [...String(name || '').replace(/^#/, '')][0] || '?'
    context.fillText(initial.toUpperCase(), box.x + box.w / 2, box.y + box.h / 2)
  }
  if (name) {
    context.font = '600 18px Figtree, sans-serif'
    context.textAlign = 'left'
    context.textBaseline = 'middle'
    context.fillStyle = 'rgba(0, 0, 0, 0.55)'
    context.fillRect(box.x + 8, box.y + box.h - 38, context.measureText(name).width + 20, 30)
    context.fillStyle = '#fff'
    context.fillText(name, box.x + 18, box.y + box.h - 23)
  }
  context.restore()
}

// A <video> before its first frame, an <img> before it loads: nothing to draw yet
function pictureSize(picture) {
  if (!picture) return null
  const w = picture.videoWidth ?? picture.naturalWidth ?? picture.width
  const h = picture.videoHeight ?? picture.naturalHeight ?? picture.height
  return w > 0 && h > 0 ? { w, h } : null
}

// The worker's answer to `type` for this recording, or its refusal
function ask(type, reply, recording, extra = {}) {
  return new Promise((resolve, reject) => {
    const offs = [
      bus.on(reply, (message) => {
        if (message.id !== recording.id) return
        done()
        resolve(message)
      }),
      bus.on('error', (message) => {
        if (message.request !== type || message.roomId !== recording.roomId) return
        done()
        reject(new Error(String(message.message || '')))
      })
    ]
    const done = () => offs.forEach((off) => off())
    bus.send(type, { roomId: recording.roomId, id: recording.id, ...extra })
  })
}

function discard(recording) {
  bus.send('recording-discard', { roomId: recording.roomId, id: recording.id })
}

// Save to this computer, Send to the room or Discard. Closed any other way it stays on the disk,
// and is offered again at the next start
function offer(recording, after = () => {}) {
  const modal = new Modal({ label: t('Your call recording'), onClose: after })
  const error = h('p', { class: 'modal__error', role: 'alert' })
  const button = (label, className, run) => {
    const element = h('button', { type: 'button', class: 'btn ' + className }, label)
    element.addEventListener('click', () => attempt(run))
    return element
  }

  const save = button(t('Save to this computer'), 'btn--primary', async () => {
    const path = await window.bridge.roomFileSaveTo?.({
      name: recording.name,
      title: t('Save the recording')
    })
    if (!path) return
    save.classList.add('is-busy')
    try {
      await ask('recording-save', 'recording-saved', recording, { path })
      discard(recording)
      modal.close()
      toast(t('Recording saved'))
    } catch (err) {
      error.textContent = err.message ? t(err.message) : t('Couldn’t save the recording.')
    } finally {
      save.classList.remove('is-busy')
    }
  })

  const send = button(t('Send to the room'), '', () => {
    const off = onShared(({ items }) => {
      if (!listOf(items).some((item) => item.path === recording.path)) return
      off()
      discard(recording)
    })
    const { path, name, size } = recording
    sendFiles({ id: recording.roomId }, [{ path, name, size, type: 'video/webm' }])
    modal.close()
    toast(t('Sending the recording to the room'))
  })

  const confirmDiscard = () => {
    const back = button(t('Cancel'), 'btn--quiet', main)
    back.autofocus = true
    modal.setContent(
      modalHead(
        t('Discard this recording?'),
        t('It’s deleted from this computer, and nobody can get it back.')
      ),
      modalActions(
        back,
        button(t('Discard'), 'btn--danger', () => {
          discard(recording)
          modal.close()
        })
      )
    )
  }

  function main() {
    modal.setContent(
      modalHead(t('Your call recording'), `${recording.name} · ${sizeOf(recording.size || 0)}`),
      error,
      modalActions(button(t('Discard'), 'btn--quiet', confirmDiscard), send, save)
    )
  }

  modal.open()
  main()
}
