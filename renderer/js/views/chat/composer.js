import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'
import './files.js'
import {
  mountPicker,
  bindPicker,
  show as showPickerTab,
  setGifs,
  focusSearch as focusPickerSearch
} from './picker.js'
import { mountReplyBar, replyTo, clearReply, isReplying, beforeReply } from './replies.js'
import {
  mountMentions,
  mentionsIn,
  clearMentions,
  setMentionsRoom,
  seedMentions
} from './mentions.js'
import {
  mountLinkBar,
  linkTyped,
  previewFor,
  clearLinkPreview,
  setLinkRoom,
  settledPreview
} from './linkpreview.js'
import './voice.js'
import {
  mountRecorder,
  close as closeRecorder,
  cancel as cancelRecorder,
  isBusy as isRecorderBusy,
  isOpen as isRecorderOpen
} from './recorder.js'
import { mountCameraButton } from './hold.js'
import { saveDraft, sending, arrived, draftOf } from './drafts.js'
import { addPanel, claim } from './panels.js'
import { closeMenu } from './popups.js'
import { snapSlot, unavailable } from '../../ui/snap-note.js'
import { bindCode, KEYS } from './codeinput.js'
import { micDenied } from '../../media/denied.js'
import { TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import { fit, watch } from '../../ui/grow.js'
import { openPollDialog } from './roompoll.js'
import { createEditor } from './editing.js'
import { newestEditable } from './edit-rules.js'
import { inMainChat, roomFace } from './state.js'
import { onContacts } from '../../ui/trust.js'
import { jumpTo } from './messages.js'
import { listOf, safely } from '../../safe.js'
import {
  mountAttachments,
  setAttachmentsRoom,
  hasAttachments,
  sendAttachments
} from './attachments.js'
import {
  mountVoiceRecorder,
  startRecording,
  stopRecording,
  sendReview,
  discardVoice,
  voiceState,
  reviewKey,
  bindMicHold
} from './voice-record.js'

const TYPING_EVERY = 3000

let ui = null
let room = null
let lastTyping = -Infinity
let mainPicker = null
let lent = null
let workerAway = false
let restored = null
let snapBar = null
let code = null
let held = null
let editor = null
let restorable = false
let wasSave = false

export function mountComposer(element, { note = null } = {}) {
  const attach = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--round btn--quiet composer__icon',
      'aria-label': t('Attach'),
      title: t('Attach'),
      'aria-haspopup': 'menu'
    },
    icon('paperclip')
  )
  const input = h('textarea', {
    class: 'composer__input',
    rows: '1',
    placeholder: t('Message'),
    'aria-label': t('Message'),
    autocomplete: 'off'
  })
  const emoji = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--round btn--quiet composer__icon composer__emoji',
      'aria-label': t('Emoji'),
      title: t('Emoji'),
      'aria-expanded': 'false',
      'aria-pressed': 'false'
    },
    icon('smile')
  )
  const video = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--icon btn--round btn--quiet composer__icon composer__video',
      'aria-label': t('Photo or video message'),
      title: t('Photo or video message (hold to record)'),
      'aria-expanded': 'false'
    },
    icon('video')
  )
  const action = h(
    'button',
    {
      type: 'submit',
      class: 'btn btn--primary btn--icon btn--round btn--xl composer__action',
      'aria-label': t('Record voice message')
    },
    h('span', { class: 'composer__action-icon composer__action-mic' }, icon('mic')),
    h('span', { class: 'composer__action-icon composer__action-stop' }, icon('stop')),
    h('span', { class: 'composer__action-icon composer__action-send' }, icon('send')),
    h('span', { class: 'composer__action-icon composer__action-save' }, icon('check'))
  )
  const picker = h('div', { class: 'picker', hidden: true })
  const recorder = h('div', { class: 'recorder', hidden: true, role: 'dialog' })
  recorder.setAttribute('aria-label', t('Record a video message'))
  const write = h('div', { class: 'composer__write' }, input)
  const field = h('div', { class: 'composer__field' }, attach, write, emoji, video)
  const voiceBar = h('div', { role: 'group', 'aria-label': t('Recording a voice message') })
  element.replaceChildren(field, voiceBar, action, picker, recorder)
  mountVoiceRecorder(voiceBar, {
    onChange: (state) => {
      element.classList.toggle('composer--voice', state !== 'idle')
      syncAction()
      if (state === 'idle') input.focus()
    }
  })
  element.addEventListener('keydown', (event) => {
    if (reviewKey(event)) return
    if (event.key === 'Escape' && voiceState() === 'recording') discardVoice()
  })
  element.classList.add('composer')
  element.dataset.tour = 'composer'
  const limitSpan = note ? h('span', { class: 'composer-limit' }) : null
  if (note) note.append(limitSpan)
  held = limitField(input, TEXT.message, limitSpan)
  ui = { element, input, emoji, video, action, picker, attach }
  mountAttachments({
    form: element,
    field,
    input,
    attach,
    onChange: () => syncAction(),
    opening: (button) => !heldByEdit(button) && makeWay('attach', button),
    also: () =>
      room && !room.secure && !room.chatMuted && !room.banned && !ui.input.disabled
        ? [{ label: t('Poll'), className: 'attach-menu__poll', run: () => openPollDialog(room) }]
        : [],
    extra: () => [{ label: t('Code block'), hint: KEYS.block, run: () => code.insertBlock() }]
  })
  mountReplyBar(element, field, input)
  mountLinkBar(element, field)
  mountMentions(element, input)
  editor = createEditor({
    form: element,
    field,
    input,
    held,
    room: () => room,
    thread: () => null,
    mentions: { seed: seedMentions, mentionsIn, reset: clearMentions },
    note,
    links: { typed: linkTyped, settled: settledPreview, clear: clearLinkPreview },
    blocked: [attach, video],
    changed: (on) => {
      setAttachmentsRoom(on || !room || room.secure ? null : room)
      autosize()
      syncAction()
    },
    flash: (id) => jumpTo(id),
    away: () => workerAway
  })
  beforeReply(() => {
    if (editor.isEditing()) editor.end()
  })
  snapBar = snapSlot('composer__snap', { dismiss: true })
  element.insertBefore(snapBar.element, field)
  code = bindCode(element, input, {
    write,
    field,
    note,
    send: action,
    strip: true,
    bar: true
  })
  watch(write, autosize)
  mountRecorder(recorder, {
    closed: () => {
      video.setAttribute('aria-expanded', 'false')
      video.focus()
    }
  })
  mountCameraButton(video, {
    room: () => room,
    opening: () => !heldByEdit(video) && makeWay('camera', video),
    held: () => sayHeld(video)
  })
  bindMicHold(action, {
    allowed: () => !editor?.isEditing() && mayRecord() && makeWay('voice', action),
    room: () => room,
    failed: (err) => micFailed(err)
  })

  mainPicker = {
    pick: (char) => insertAtCaret(char),
    sticker: (sticker) => sendSticker(sticker),
    close: () => closePicker(true),
    room: () => room
  }
  mountPicker(picker, mainPicker)
  addPanel('picker', { isOpen: () => !picker.hidden, close: () => closePicker(false) })
  addPanel('camera', { isOpen: isRecorderOpen, close: cancelRecorder, holds: isRecorderBusy })

  input.addEventListener('input', () => {
    restorable = false
    if (editor.typed()) {
      autosize()
      syncAction()
      return
    }
    saveDraft(room, input.value)
    restored = null
    autosize()
    syncAction()
    signalTyping()
    linkTyped(room, input.value)
  })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      element.requestSubmit()
    }
    if (event.key === 'Escape' && !picker.hidden) closePicker(true)
    else if (event.key === 'Escape' && editor.isEditing()) editor.end()
    else if (event.key === 'Escape' && isReplying()) clearReply()
    else if (upToEdit(event)) {
      const message = newestEditable(room, listOf(room?.history).filter(inMainChat))
      if (message) {
        event.preventDefault()
        startEdit(message)
      }
    }
  })
  element.addEventListener('submit', (event) => {
    event.preventDefault()
    if (editor.isEditing()) {
      editor.submit()
      return
    }
    const text = input.value.trim()
    if (!text && room?.secure) return
    if (!text && !hasAttachments()) {
      const state = voiceState()
      if (state === 'recording') stopRecording()
      else if (state === 'review') sendReview()
      else if (room) {
        if (!makeWay('voice', action)) return
        snapBar.clear()
        startRecording(room).then(
          () => action.focus(),
          (err) => micFailed(err)
        )
      }
      return
    }
    if (!room) return
    if (!held.ok()) {
      input.focus()
      return
    }
    if (workerAway) {
      showTip(action, t('Reconnecting…'))
      return
    }
    const extras = extrasFor(text)
    if (!sendAttachments(room, text, extras)) {
      bus.send('add-message', { roomId: room.id, text, ...extras })
    }
    if (text) sending(room, text)
    restored = null
    clearReply()
    clearMentions()
    clearLinkPreview()
    input.value = ''
    autosize()
    syncAction()
    closePicker(false)
    input.focus()
  })
  for (const type of ['worker-reconnecting', 'worker-gave-up']) {
    events.on(type, () => (workerAway = true))
  }
  bus.on('messages', ({ roomId, messages }) => {
    if (!room || room.id !== roomId) return
    if (restorable) {
      queueMicrotask(
        safely(() => {
          if (restorable && editor.restore()) restorable = false
        })
      )
    }
    const text = arrived(room, messages)
    if (text !== null && restored === text && input.value === text) {
      input.value = ''
      restored = null
      saveDraft(room, '')
      autosize()
      syncAction()
    }
  })
  emoji.addEventListener('click', () => togglePicker('Emoji'))
  events.on(
    'edit-message',
    safely(({ roomId, id, thread } = {}) => {
      if (thread || !room || room.id !== roomId) return
      const message = listOf(room.history).find((item) => item?.id === id)
      if (message) startEdit(message)
    })
  )
  document.addEventListener('click', (event) => {
    if (picker.hidden || lent) return
    if (!picker.contains(event.target) && !emoji.contains(event.target)) {
      closePicker(false)
    }
  })
  syncAction()
}

function placeholderOf(room) {
  return room?.broken
    ? t('This room couldn’t open on this device')
    : room?.refused
      ? t('This room didn’t let this device in')
      : room?.syncing
        ? t('This room is coming over from your other devices…')
        : room?.waiting
          ? t('Waiting for a member to let this device in…')
          : room?.direct?.waiting
            ? t('Wait for them to reply')
            : room
              ? t('Message {room}', { room: roomFace(room).name })
              : t('Message')
}

export function renamed() {
  if (ui) ui.input.placeholder = placeholderOf(room)
}

onContacts(() => room?.direct && renamed())

export function setRoom(next) {
  const before = room
  const moved = (before?.id || null) !== (next?.id || null)
  if (moved) editor?.leave()
  room = next
  if (!ui) return
  if (moved) {
    ui.input.value = draftOf(next)
    restored = ui.input.value || null
    autosize()
  }
  if (!room) cancelRecorder()
  else if (!isRecorderBusy()) closeRecorder()
  ui.input.disabled = Boolean(
    room?.syncing || room?.refused || room?.waiting || room?.direct?.waiting
  )
  ui.input.placeholder = placeholderOf(room)
  closePicker(false)
  clearReply()
  snapBar?.clear()
  code?.reset()
  setMentionsRoom(room)
  setLinkRoom()
  const secure = !!room?.secure
  ui.attach.hidden = secure
  ui.video.hidden = secure
  setGifs(!secure)
  ui.element.classList.toggle('composer--secure', secure)
  setAttachmentsRoom(secure || editor?.isEditing() ? null : room)
  if (moved && room) {
    restorable = !editor?.restore()
  }
  syncAction()
}

function startEdit(message) {
  if (!ui || !room) return false
  closePicker(false)
  clearReply()
  restorable = false
  return editor.start(message)
}

function upToEdit(event) {
  if (event.key !== 'ArrowUp' || event.defaultPrevented || event.isComposing) return false
  if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false
  if (!ui || !room || ui.input.value !== '' || editor.isEditing()) return false
  if (!ui.picker.hidden || isReplying() || voiceState() !== 'idle' || isRecorderOpen()) {
    return false
  }
  return true
}

function heldByEdit(button) {
  if (!editor?.isEditing()) return false
  showTip(button, t('Finish editing first'))
  return true
}

export function focus() {
  ui?.input.focus()
}

function extrasFor(text) {
  const extras = {}
  const reply = replyTo(room)
  if (reply) extras.reply = reply
  const mentions = text ? mentionsIn(text) : []
  if (mentions.length > 0) extras.mentions = mentions
  const preview = previewFor(room, text)
  if (preview) extras.preview = preview
  return extras
}

function sendSticker({ id, label }) {
  if (!room || ui.input.disabled) return
  const reply = replyTo(room)
  bus.send('add-message', { roomId: room.id, text: label, sticker: id, ...(reply && { reply }) })
  clearReply()
  closePicker(true)
}

function syncAction() {
  held?.paint()
  const editing = !!editor?.isEditing()
  ui.action.classList.toggle('composer__action--save', editing)
  if (editing) {
    const off = editor.state() === 'empty' || !held?.ok() || editor.isSaving()
    ui.action.classList.remove('composer__action--stop', 'btn--hangup', 'composer__action--send')
    ui.action.classList.add('btn--primary')
    ui.action.classList.toggle('is-busy', editor.isSaving())
    if (off) ui.action.setAttribute('aria-disabled', 'true')
    else ui.action.removeAttribute('aria-disabled')
    ui.action.setAttribute('aria-label', t('Save'))
    ui.action.setAttribute('title', t('Save (↩)'))
    wasSave = true
    editor.paint()
    return
  }
  ui.action.classList.remove('is-busy')
  ui.action.removeAttribute('aria-disabled')
  if (wasSave) {
    wasSave = false
    if (code?.isCode()) ui.action.setAttribute('title', t('Send ({key})', { key: KEYS.send }))
    else ui.action.removeAttribute('title')
  }
  const ready = ui.input.value.trim().length > 0 || hasAttachments()
  const voice = voiceState()
  const stop = voice === 'recording'
  ui.action.classList.toggle('composer__action--stop', stop)
  ui.action.classList.toggle('btn--hangup', stop)
  ui.action.classList.toggle('btn--primary', !stop)
  ui.action.classList.toggle(
    'composer__action--send',
    !stop && (ready || voice === 'review' || !!room?.secure)
  )
  ui.action.setAttribute(
    'aria-label',
    stop
      ? t('Stop recording')
      : voice === 'review'
        ? t('Send voice message')
        : ready || room?.secure
          ? t('Send')
          : t('Record voice message')
  )
}

function mayRecord() {
  if (!room || room.secure || ui.input.disabled || voiceState() !== 'idle') return false
  if (editor?.isEditing()) return false
  return !ui.input.value.trim() && !hasAttachments()
}

async function micFailed(err) {
  if (unavailable(err) && (await snapBar.check(['microphone']))) return
  showTip(
    ui.action,
    err.name === 'NotAllowedError' ? micDenied() : t("Couldn't open the microphone.")
  )
}

function autosize() {
  const input = ui.input
  if (input.value) input.setAttribute('dir', 'auto')
  else input.removeAttribute('dir')
  code?.sync()
  const max = code?.isCode() ? 320 : 160
  const height = fit(input, max)
  input.style.overflowY = code?.isCode() && height <= max ? 'hidden' : ''
  ui.element.classList.toggle('composer--tall', height > 44)
  code?.sync()
}

function signalTyping() {
  if (!room || settings.get('typing') === false || !ui.input.value.trim()) return
  const now = performance.now()
  if (now - lastTyping < TYPING_EVERY) return
  lastTyping = now
  bus.send('typing', { roomId: room.id })
}

function insertAtCaret(text) {
  const input = ui.input
  const start = input.selectionStart ?? input.value.length
  const end = input.selectionEnd ?? input.value.length
  input.setRangeText(text, start, end, 'end')
  input.dispatchEvent(new Event('input'))
  input.focus()
}

export function makeWay(name, button) {
  if (claim(name)) {
    sayHeld(button)
    return false
  }
  closeMenu()
  return true
}

function sayHeld(button) {
  showTip(button, t('Send or discard the video message first.'))
}

function togglePicker(tab) {
  if (lent) closePicker(false)
  const open = !ui.picker.hidden
  const sameTab = ui.picker.dataset.tab === tab
  if (open && sameTab) {
    closePicker(true)
    return
  }
  if (!open && !makeWay('picker', ui.emoji)) return
  ui.picker.hidden = false
  ui.picker.dataset.tab = tab
  showPickerTab(tab)
  ui.emoji.setAttribute('aria-expanded', 'true')
  ui.emoji.setAttribute('aria-pressed', 'true')
  ui.element.classList.add('composer--picking')
  focusPickerSearch()
}

export function pickerFor(form, callbacks) {
  return {
    isOpen: () => lent === form && !ui.picker.hidden,
    toggle(tab) {
      if (lent === form && !ui.picker.hidden && ui.picker.dataset.tab === tab) {
        closePicker(false)
        return
      }
      closePicker(false)
      lent = form
      form.append(ui.picker)
      bindPicker(callbacks)
      ui.picker.hidden = false
      ui.picker.dataset.tab = tab
      showPickerTab(tab)
      form.classList.add('composer--picking')
      focusPickerSearch()
    },
    close: () => closePicker(false)
  }
}

function takeBackPicker() {
  if (!lent) return
  lent.classList.remove('composer--picking')
  lent = null
  ui.element.append(ui.picker)
  bindPicker(mainPicker)
}

function closePicker(refocus) {
  if (!ui || ui.picker.hidden) return
  takeBackPicker()
  ui.picker.hidden = true
  ui.emoji.setAttribute('aria-expanded', 'false')
  ui.emoji.setAttribute('aria-pressed', 'false')
  ui.element.classList.remove('composer--picking')
  if (refocus) ui.input.focus()
}
