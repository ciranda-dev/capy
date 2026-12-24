import * as bus from '../../bus.js'
import { t } from '../../i18n.js'
import { TEXT } from '../../limits.js'
import { request } from '../../request.js'
import { attempt, safely, listOf } from '../../safe.js'
import { avatar } from '../../ui/avatar.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { limitField } from '../../ui/limit.js'
import { openMicStream } from '../../media/devices.js'
import { micRefused } from '../../media/denied.js'
import { clock } from '../call/insights.js'
import { voicePlayer } from '../chat/voice.js'
import { sendClip } from '../chat/clips.js'
import { MIME, MAX_MS, decodeOf, metaOf, isRecording } from '../chat/voice-record.js'
import { Modal, modalHead, modalActions } from '../chat/modal.js'
import { h } from '../chat/dom.js'
import { who, el } from './state.js'
import { replayMoment, secondsAt, spanOf, markersOf, recordingOf } from './comments-model.js'
import { markSeen } from './comments-seen.js'

const PIECE_MS = 1000
const MIN_MS = 600 // shorter is a slip of the finger, not a comment

let replay = null

export function readComments(roomId, callId) {
  bus.send('get-call-comments', { roomId, callId })
}

export function closeComments() {
  if (!replay) return
  discardVoice(replay)
  replay.video?.pause()
  replay = null
}

export function commentsView(roomId, callId, notes, state, { render, openTranscript }) {
  const parts = partsFor(roomId, callId, render)
  parts.openTranscript = openTranscript
  const view = el('section', 'call-comments')
  const list = state?.comments ? listOf(state.comments) : []
  parts.list = list
  if (state?.comments) markSeen(roomId, callId, list)
  view.append(replayBox(parts, state, notes), composer(parts))
  view.append(listBox(parts, state))
  return view
}

export function commentAt(roomId, callId, ms) {
  if (!replay || replay.callId !== callId) return
  pick(replay, ms)
}

function partsFor(roomId, callId, render) {
  if (replay?.callId === callId && replay.roomId === roomId) {
    replay.render = render
    return replay
  }
  closeComments()
  replay = {
    roomId,
    callId,
    render,
    span: 1,
    list: [],
    picked: null,
    recording: null,
    video: null,
    files: null,
    input: null,
    limit: null,
    held: null,
    error: null,
    sending: false,
    opening: false,
    voice: null,
    openTranscript: () => {},
    say: null
  }
  return replay
}

function momentOf(parts) {
  if (parts.video && parts.files?.link) {
    const { offsetMs } = parts.recording
    const { currentTime, duration } = parts.video
    return replayMoment(offsetMs, currentTime, parts.picked, parts.span, duration)
  }
  return Math.min(parts.picked ?? 0, parts.span)
}

function pick(parts, ms) {
  parts.picked = Math.max(0, Math.min(ms, parts.span))
  if (parts.video && parts.files?.link) {
    parts.video.currentTime = secondsAt(parts.recording.offsetMs, parts.picked)
  }
  sayMoment(parts)
  parts.input?.focus({ preventScroll: true })
}

function go(parts, ms) {
  parts.picked = ms
  if (parts.video && parts.files?.link) {
    parts.video.currentTime = secondsAt(parts.recording.offsetMs, ms)
    parts.video.play().catch(() => {})
    parts.video.scrollIntoView({ block: 'nearest' })
    return
  }
  parts.openTranscript(ms)
}

function replayBox(parts, state, notes) {
  const box = el('div', 'call-comments__replay')
  const recording = state?.comments ? recordingOf(state.recordings) : null
  parts.span = spanOf(notes, parts.list, recording)
  if (recording && recording.id !== parts.recording?.id) {
    parts.recording = recording
    parts.files = null
    parts.video = null
    askFiles(parts)
  }
  if (!recording) {
    parts.recording = null
    parts.video = null
  }
  if (parts.recording) box.append(playerOf(parts))
  else if (listOf(state?.waiting).length > 0) {
    // its key is on its way (the worker asked for it): messages-changed reads it again
    const wait = el('div', 'call-comments__player-wait')
    wait.append(icon('video'), el('span', '', t('Opening the recording…')))
    box.append(wait)
  } else if (state?.comments) {
    box.append(
      el(
        'p',
        'call-comments__no-recording',
        t(
          'Nobody sent a recording of this call to the room. A comment’s time opens the transcript there.'
        )
      )
    )
  }
  box.append(lineOf(parts))
  return box
}

function askFiles(parts) {
  const { roomId, recording } = parts
  request(
    'get-files',
    { roomId, messageId: recording.id },
    'files',
    (m) => m.messageId === recording.id
  )
    .then((answer) => {
      if (parts !== replay || parts.recording !== recording) return
      parts.files = listOf(answer.files)[0] || { link: null }
      parts.render()
    })
    .catch((err) => {
      if (parts !== replay) return
      parts.files = { link: null, error: err.message }
      parts.render()
    })
}

function playerOf(parts) {
  const files = parts.files
  if (files?.link) {
    if (!parts.video) {
      const video = document.createElement('video')
      video.className = 'call-comments__video'
      video.controls = true
      video.preload = 'metadata'
      video.src = files.link
      video.setAttribute('aria-label', t('Recording of the call'))
      for (const name of ['timeupdate', 'seeked', 'play', 'pause']) {
        video.addEventListener(name, () => sayMoment(parts))
      }
      parts.video = video
    }
    return parts.video
  }
  const box = el('div', 'call-comments__player-wait')
  box.append(icon('video'))
  if (!files) {
    box.append(el('span', '', t('Opening the recording…')))
  } else if (files.manual) {
    box.append(el('span', '', t('The recording isn’t on this computer yet.')))
    const download = el('button', 'btn btn--sm', t('Download'))
    download.type = 'button'
    download.addEventListener(
      'click',
      safely(() => {
        bus.send('download-files', { roomId: parts.roomId, messageId: parts.recording.id })
        parts.files = null
        parts.render()
        setTimeout(() => askFiles(parts), 1000)
      })
    )
    box.append(download)
  } else {
    box.append(
      el(
        'span',
        '',
        files.error
          ? t('Couldn’t open the recording: {error}', { error: files.error })
          : t('This recording can’t be played here. Its message in the chat downloads it.')
      )
    )
  }
  return box
}

function lineOf(parts) {
  const line = el('div', 'call-comments__line')
  const track = el('div', 'call-comments__track')
  track.setAttribute('role', 'slider')
  track.tabIndex = 0
  track.setAttribute('aria-label', t('Moment of the call'))
  track.setAttribute('aria-valuemin', '0')
  track.setAttribute('aria-valuemax', String(Math.round(parts.span / 1000)))
  const head = el('i', 'call-comments__head')
  track.append(head)
  const fractionAt = (event) => {
    const box = track.getBoundingClientRect()
    const rtl = window.getComputedStyle(track).direction === 'rtl'
    const x = rtl ? box.right - event.clientX : event.clientX - box.left
    return Math.max(0, Math.min(1, x / box.width))
  }
  track.addEventListener(
    'click',
    safely((event) => {
      if (event.target.closest('.call-comments__marker')) return
      pick(parts, Math.round(fractionAt(event) * parts.span))
    })
  )
  track.addEventListener(
    'keydown',
    safely((event) => {
      const step = event.shiftKey ? 30000 : 5000
      const rtl = window.getComputedStyle(track).direction === 'rtl'
      const forward = {
        ArrowRight: rtl ? -1 : 1,
        ArrowLeft: rtl ? 1 : -1,
        ArrowUp: 1,
        ArrowDown: -1
      }
      if (event.key in forward) pick(parts, momentOf(parts) + forward[event.key] * step)
      else if (event.key === 'Home') pick(parts, 0)
      else if (event.key === 'End') pick(parts, parts.span)
      else return
      event.preventDefault()
    })
  )
  for (const marker of markersOf(parts.list, parts.span)) {
    const button = el('button', 'call-comments__marker')
    button.type = 'button'
    button.style.insetInlineStart = (marker.at * 100).toFixed(3) + '%'
    const label =
      marker.count === 1
        ? t('A comment at {time}', { time: clock(marker.momentMs) })
        : t('{count} comments at {time}', { count: marker.count, time: clock(marker.momentMs) })
    button.setAttribute('aria-label', label)
    button.title = label
    button.addEventListener(
      'click',
      safely(() => {
        go(parts, marker.momentMs)
        const item = document.querySelector(`.call-comment[data-id="${marker.id}"]`)
        item?.classList.add('is-found')
        setTimeout(() => item?.classList.remove('is-found'), 1800)
      })
    )
    track.append(button)
  }
  const ends = el('div', 'call-comments__ends mono')
  ends.append(el('span', '', clock(0)), el('span', '', clock(parts.span)))
  line.append(track, ends)
  parts.head = head
  parts.track = track
  sayMoment(parts)
  return line
}

function sayMoment(parts) {
  const ms = momentOf(parts)
  if (parts.head) parts.head.style.insetInlineStart = ((ms / parts.span) * 100).toFixed(3) + '%'
  parts.track?.setAttribute('aria-valuenow', String(Math.round(ms / 1000)))
  parts.track?.setAttribute('aria-valuetext', clock(ms))
  if (parts.say) parts.say.textContent = t('Add a comment at {time}', { time: clock(ms) })
}

function composer(parts) {
  const box = el('form', 'call-comments__composer')
  box.noValidate = true
  const title = el('h3', 'call-comments__add')
  parts.say = title
  const hint = el(
    'p',
    'call-comments__hint',
    parts.recording
      ? t('Pause the recording, or pick a moment on the line, where you want to comment.')
      : t('Pick a moment on the line, or a line of the transcript, where you want to comment.')
  )
  if (!parts.input) {
    const input = document.createElement('textarea')
    input.className = 'input call-comments__input'
    input.rows = 3
    input.dir = 'auto'
    input.placeholder = t('Write a comment…')
    input.setAttribute('aria-label', t('Comment'))
    parts.input = input
    parts.limit = el('span', 'call-comments__limit')
    parts.held = limitField(input, TEXT.callComment, parts.limit)
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        sendText(parts)
      }
    })
  }
  const error = el('p', 'call-comments__error')
  error.setAttribute('role', 'alert')
  if (parts.error) error.textContent = parts.error
  error.hidden = !parts.error
  const actions = el('div', 'actions call-comments__actions')
  actions.append(...voiceControls(parts))
  if (!parts.voice) {
    const send = el('button', 'btn btn--primary call-comments__send')
    send.type = 'submit'
    send.append(icon('send'), document.createTextNode(t('Comment')))
    send.disabled = parts.sending
    actions.append(send)
  }
  box.addEventListener(
    'submit',
    safely((event) => {
      event.preventDefault()
      sendText(parts)
    })
  )
  box.append(title, hint)
  if (!parts.voice) box.append(parts.input, parts.limit)
  box.append(error, actions)
  sayMoment(parts)
  return box
}

async function sendText(parts) {
  const text = parts.input.value.trim()
  if (!text || parts.sending || !parts.held?.ok()) return
  const { roomId, callId } = parts
  parts.sending = true
  parts.error = null
  parts.render()
  try {
    const momentMs = momentOf(parts)
    await request(
      'add-call-comment',
      { roomId, callId, momentMs, text },
      'call-comment-added',
      (m) => m.callId === callId
    )
    parts.input.value = ''
    readComments(roomId, callId)
  } catch (err) {
    parts.error = err.message
  } finally {
    parts.sending = false
    if (parts === replay) parts.render()
  }
}

function voiceControls(parts) {
  const voice = parts.voice
  const button = (label, className, run, name) => {
    const element = el('button', 'btn ' + className)
    element.type = 'button'
    if (name) element.append(icon(name))
    element.append(document.createTextNode(label))
    element.addEventListener('click', safely(run))
    return element
  }
  if (!voice) {
    return [
      button(
        t('Record a voice comment'),
        'btn--quiet call-comments__mic',
        () => record(parts),
        'mic'
      )
    ]
  }
  if (voice.state === 'recording') {
    const time = el('span', 'call-comments__rec mono', clock(performance.now() - voice.started))
    voice.time = time
    return [
      el('span', 'call-comments__dot'),
      time,
      button(t('Delete recording'), 'btn--quiet', () => discardVoice(parts, true), 'trash'),
      button(t('Stop recording'), 'btn--primary', () => stopVoice(parts), 'stop')
    ]
  }
  if (voice.state === 'sending') return [el('span', 'call-comments__rec', t('Sending…'))]
  if (!voice.audio) {
    voice.audio = document.createElement('audio')
    voice.audio.controls = true
    voice.audio.className = 'call-comments__review'
    voice.audio.src = voice.url
    voice.audio.setAttribute('aria-label', t('Play recording'))
  }
  return [
    voice.audio,
    button(t('Discard'), 'btn--quiet', () => discardVoice(parts, true), 'trash'),
    button(t('Send voice comment'), 'btn--primary', () => sendVoice(parts), 'send')
  ]
}

async function record(parts) {
  if (parts.voice || parts.opening) return
  if (isRecording()) {
    toast(t('Finish your voice message first.'))
    return
  }
  let stream
  parts.opening = true
  try {
    stream = await openMicStream()
  } catch (err) {
    if (replay === parts) toast(micRefused(err) || t("Couldn't open the microphone."))
    return
  } finally {
    parts.opening = false
  }
  if (replay !== parts) {
    for (const track of stream.getTracks()) track.stop()
    return
  }
  const recorder = new window.MediaRecorder(stream, { mimeType: MIME, audioBitsPerSecond: 48000 })
  const voice = {
    state: 'recording',
    stream,
    recorder,
    chunks: [],
    started: performance.now(),
    moment: momentOf(parts),
    timer: null,
    time: null
  }
  recorder.ondataavailable = (event) => {
    if (event.data?.size > 0) voice.chunks.push(event.data)
  }
  recorder.start(PIECE_MS)
  voice.timer = setInterval(() => {
    const elapsed = performance.now() - voice.started
    if (voice.time) voice.time.textContent = clock(elapsed)
    if (elapsed >= MAX_MS) stopVoice(parts)
  }, 250)
  parts.voice = voice
  parts.video?.pause()
  parts.error = null
  parts.render()
}

async function stopVoice(parts) {
  const voice = parts.voice
  if (!voice || voice.state !== 'recording') return
  clearInterval(voice.timer)
  const measured = performance.now() - voice.started
  await new Promise((resolve) => {
    voice.recorder.addEventListener('stop', resolve, { once: true })
    if (voice.recorder.state !== 'inactive') voice.recorder.stop()
    else resolve()
  })
  release(voice)
  if (parts.voice !== voice) return
  if (measured < MIN_MS || voice.chunks.length === 0) {
    parts.voice = null
    parts.render()
    return
  }
  voice.meta = metaOf(await decodeOf(voice.chunks), measured)
  voice.url = URL.createObjectURL(new Blob(voice.chunks, { type: MIME }))
  voice.state = 'review'
  if (parts === replay) parts.render()
}

async function sendVoice(parts) {
  const voice = parts.voice
  if (!voice || voice.state !== 'review') return
  const { roomId, callId } = parts
  voice.state = 'sending'
  parts.render()
  try {
    await sendClip(roomId, voice.chunks, {
      kind: 'voice',
      meta: voice.meta,
      comment: { callId, momentMs: voice.moment }
    })
    URL.revokeObjectURL(voice.url)
    parts.voice = null
    parts.voiceSent = true // its end may still be refused (clip-end's error, below)
  } catch (err) {
    voice.state = 'review'
    parts.error = err.message ? t(err.message) : t('Couldn’t send the voice comment.')
  }
  if (parts === replay) parts.render()
}

function discardVoice(parts, draw = false) {
  const voice = parts.voice
  if (!voice) return
  parts.voice = null
  clearInterval(voice.timer)
  if (voice.recorder.state !== 'inactive') {
    voice.recorder.ondataavailable = null
    voice.recorder.stop()
  }
  release(voice)
  voice.audio?.pause()
  if (voice.url) URL.revokeObjectURL(voice.url)
  if (draw) parts.render()
}

function release(voice) {
  for (const track of voice.stream.getTracks()) track.stop()
}

function listBox(parts, state) {
  const box = el('div', 'call-comments__list-box')
  if (!state) {
    box.append(el('p', 'notes__empty', t('Reading the comments…')))
    return box
  }
  if (state.error) {
    const line = el('p', 'call-comments__error')
    line.setAttribute('role', 'alert')
    line.textContent = t('Couldn’t read the comments: {error}', { error: state.error })
    const again = el('button', 'btn btn--sm', t('Try again'))
    again.type = 'button'
    again.addEventListener(
      'click',
      safely(() => readComments(parts.roomId, parts.callId))
    )
    box.append(line, again)
    return box
  }
  if (parts.list.length === 0) {
    box.append(
      el(
        'p',
        'call-comments__empty',
        t(
          'No comments yet. Anyone in the room can add one at a moment of the call, by text or by voice.'
        )
      )
    )
    return box
  }
  const heading = el(
    'h3',
    'call-comments__count',
    parts.list.length === 1 ? t('1 comment') : t('{count} comments', { count: parts.list.length })
  )
  const list = el('ol', 'call-comments__list')
  for (const comment of parts.list) {
    const item = attempt(() => commentItem(parts, comment), null)
    if (item) list.append(item)
  }
  box.append(heading, list)
  return box
}

function commentItem(parts, comment) {
  const item = el('li', 'call-comment')
  item.dataset.id = comment.id
  item.dataset.moment = String(comment.momentMs)
  const person = who(parts.roomId, comment.by)
  const name = person.name || '#' + person.tag
  const head = el('div', 'call-comment__head')
  const chip = el(
    'button',
    'chip chip--btn chip--mono call-comment__moment',
    clock(comment.momentMs)
  )
  chip.type = 'button'
  chip.title = parts.recording
    ? t('Play the recording from this moment')
    : t('Open the transcript at this moment')
  chip.setAttribute(
    'aria-label',
    t('{time} into the call', { time: clock(comment.momentMs) }) + ' · ' + chip.title
  )
  chip.addEventListener(
    'click',
    safely(() => go(parts, comment.momentMs))
  )
  head.append(
    avatar({ key: person.key, name, look: person.look ?? 0, size: 28 }),
    el('span', 'call-comment__name', person.me ? t('{name} (you)', { name }) : name),
    chip
  )
  if (comment.mayDelete) {
    const remove = el('button', 'btn btn--icon btn--quiet call-comment__delete')
    remove.type = 'button'
    remove.setAttribute('aria-label', t('Delete comment'))
    remove.title = t('Delete comment')
    remove.append(icon('trash'))
    remove.addEventListener(
      'click',
      safely(() => confirmDelete(parts, comment))
    )
    head.append(remove)
  }
  item.append(head)
  if (comment.voice) item.append(voicePlayer(parts.roomId, { id: comment.voice }, name))
  else {
    const text = el('p', 'call-comment__text', comment.text)
    text.dir = 'auto'
    text.translate = false
    item.append(text)
  }
  return item
}

function confirmDelete(parts, comment) {
  const modal = new Modal({ label: t('Delete this comment?') })
  const error = h('p', { class: 'modal__error', role: 'alert' })
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  cancel.addEventListener('click', () => modal.close())
  cancel.autofocus = true
  const remove = h('button', { type: 'button', class: 'btn btn--danger' }, t('Delete'))
  remove.addEventListener(
    'click',
    safely(async () => {
      remove.classList.add('is-busy')
      try {
        const { roomId, callId } = parts
        await request(
          'delete-call-comment',
          { roomId, callId, id: comment.id },
          'call-comment-deleted',
          (m) => m.id === comment.id
        )
        modal.close()
        readComments(roomId, callId)
      } catch (err) {
        error.textContent = err.message
      } finally {
        remove.classList.remove('is-busy')
      }
    })
  )
  modal.open()
  modal.setContent(
    modalHead(t('Delete this comment?'), t('It’s deleted for everyone in the room.')),
    error,
    modalActions(cancel, remove)
  )
}

bus.on('error', (message) => {
  if (message.request !== 'clip-end' || !replay?.voiceSent) return
  if (message.roomId !== replay.roomId) return
  replay.voiceSent = false
  replay.error = message.message
    ? t(String(message.message))
    : t('Couldn’t send the voice comment.')
  replay.render()
})
