// The composer: attach (photos, videos and files, files.js), the message field, emoji (the
// picker, whose GIFs tab has GIFs from your computer, gifs.js) and a video message (recorder.js),
// and one round button that is the mic while the field is empty and send once there's text or a
// file (the icon turns 90° as it swaps). The mic records a voice message (voice.js): the field
// gives way to the recording bar and the button stops it (a tap starts and stops it, a hold
// records while it's held), into a review where it is Send; Esc or the bin discards it. Enter
// sends, Shift+Enter adds a line. Also a "Replying to" bar over the field (replies.js), '@' to
// mention someone in the room (mentions.js), stickers from the picker, each sent as it's picked,
// and a preview card over the field for a link typed (linkpreview.js), sent with the message. The
// picker and the camera panel are never open together, here or in a thread (panels.js). Code:
// from the format bar over a selection, Attach's Code block row, "Paste as code" and the keys,
// the draft drawn in mono with its blocks on a band, and the hint under the composer while the
// caret is in one (codeinput.js). It edits your messages too (editing.js): the edit bar in the
// reply bar's slot, Save in the round button's place, Up arrow in an empty field.
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'
// still loaded here, so every module loads in the order it did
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
// still loaded here, so every module loads in the order it did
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
import { inMainChat } from './state.js'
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
let lastTyping = 0
let mainPicker = null // what the picker does for this composer
let lent = null // the form of a thread's composer while it has the picker
let workerAway = false // the worker stopped and main is starting it again
let restored = null // the unsent text put back in the composer, until the room shows it
let snapBar = null // where a snap says how to turn its microphone on (ui/snap-note.js)
let code = null // code in the draft (codeinput.js)
let held = null // the message's limit, said in the line under the composer
let editor = null // an edit of one of your messages (editing.js)
let restorable = false // the room just showed, and an edit kept for it may open again
let wasSave = false // the round button was Save, whose title it gives back

// `note` is the line under the composer, where the code hint shows
export function mountComposer(element, { note = null } = {}) {
  const attach = h(
    'button',
    {
      type: 'button',
      // the field's buttons are round quiet icon buttons of the standard (40), the send
      // and mic one an xl primary; composer__* stay as the hooks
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
      'aria-pressed': 'false' // lit while the picker is open (the standard's lit toggle)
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
  // the textarea and, behind it, the mirror that draws a draft with code (codeinput.js)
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
    // under review, Space plays, Enter sends, Escape discards
    if (reviewKey(event)) return
    if (event.key === 'Escape' && voiceState() === 'recording') discardVoice()
  })
  element.classList.add('composer')
  element.dataset.tour = 'composer'
  // what is left of a message near its 4096, and how much is over past it, in the line under
  // the composer (the lock's place while it says it), or a line of its own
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
    // a poll, in a room that takes messages (never a secure room, nor a thread's composer)
    also: () =>
      room && !room.secure && !room.chatMuted && !room.banned && !ui.input.disabled
        ? [{ label: t('Poll'), className: 'attach-menu__poll', run: () => openPollDialog(room) }]
        : [],
    // what goes in a message besides words, a block of code too
    extra: () => [{ label: t('Code block'), hint: KEYS.block, run: () => code.insertBlock() }]
  })
  mountReplyBar(element, field, input)
  mountLinkBar(element, field)
  mountMentions(element, input)
  // the edit bar takes the reply bar's slot (the two are never open together)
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
      // files aren't edited: the tray (and a drop or a paste of files) waits for the edit's end
      setAttachmentsRoom(on || !room || room.secure ? null : room)
      autosize()
      syncAction()
    },
    flash: (id) => jumpTo(id),
    away: () => workerAway
  })
  // A reply started while an edit is open closes the edit (its text dropped, the message as it
  // was), and what was being written before it comes back
  beforeReply(() => {
    if (editor.isEditing()) editor.end()
  })
  // a snap whose microphone plug isn't connected says, over the field, how to turn it on
  snapBar = snapSlot('composer__snap', { dismiss: true })
  element.insertBefore(snapBar.element, field)
  // after the mention list's keys
  code = bindCode(element, input, {
    write,
    field,
    note,
    send: action,
    strip: true,
    bar: true
  })
  // the field measured again as it comes on screen and as its width changes (ui/grow.js)
  watch(write, autosize)
  mountRecorder(recorder, {
    closed: () => {
      video.setAttribute('aria-expanded', 'false')
      video.focus()
    }
  })
  // A click opens the photo or video panel, a hold records a video message (hold.js)
  mountCameraButton(video, {
    room: () => room,
    opening: () => !heldByEdit(video) && makeWay('camera', video),
    held: () => sayHeld(video)
  })
  // the mic held records while it's held; a tap starts it as a click does
  bindMicHold(action, {
    allowed: () => !editor?.isEditing() && mayRecord() && makeWay('voice', action),
    room: () => room,
    failed: (err) => micFailed(err)
  })

  mainPicker = {
    pick: (char) => insertAtCaret(char),
    sticker: (sticker) => sendSticker(sticker),
    close: () => closePicker(true),
    room: () => room // where a GIF goes
  }
  mountPicker(picker, mainPicker)
  // One composer panel at a time (panels.js): the other closes as its own Cancel would (the
  // camera's stops the camera), and a video message recording or waiting for Send stays
  addPanel('picker', { isOpen: () => !picker.hidden, close: () => closePicker(false) })
  addPanel('camera', { isOpen: isRecorderOpen, close: cancelRecorder, holds: isRecorderBusy })

  input.addEventListener('input', () => {
    restorable = false
    // an edit keeps its own draft, and is quiet: nobody sees you typing it
    if (editor.typed()) {
      autosize()
      syncAction()
      return
    }
    saveDraft(room, input.value) // kept through a reload of the window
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
      // Up arrow in an empty field edits your newest message here, as Slack does; with
      // text in the field the arrow is the text's
      const message = newestEditable(room, listOf(room?.history).filter(inMainChat))
      if (message) {
        event.preventDefault()
        startEdit(message)
      }
    }
  })
  element.addEventListener('submit', (event) => {
    event.preventDefault()
    // Enter (or Save) while editing saves the edit, and nothing else goes
    if (editor.isEditing()) {
      editor.submit()
      return
    }
    const text = input.value.trim()
    if (!text && room?.secure) return // no voice messages in a secure room
    if (!text && !hasAttachments()) {
      // The mic: record a voice message, stop the one recording into its review (never
      // sent on its own), or send the one under review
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
    // a message longer than one stays as typed, and the line under the composer says by how much
    if (!held.ok()) {
      input.focus()
      return
    }
    // nothing would reach a worker that is away: the message stays in the composer (and
    // in its draft), and the window loads again once the worker is back
    if (workerAway) {
      showTip(action, t('Reconnecting…'))
      return
    }
    const extras = extrasFor(text)
    if (!sendAttachments(room, text, extras)) {
      bus.send('add-message', { roomId: room.id, text, ...extras })
    }
    if (text) sending(room, text) // kept until the room shows it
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
  // a message kept as unsent that the room now shows was sent: the composer lets go of
  // it, if it still shows it as it was put back
  bus.on('messages', ({ roomId, messages }) => {
    if (!room || room.id !== roomId) return
    // an edit kept for this room opens once its message is here (after a reload, the room
    // shows before its messages come), unless you started writing meanwhile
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
  // the room's More menu, E on a message, or the right-click menu (messages.js): the edit
  // opens here, unless the message is in a thread (that composer opens it)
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
          : room
            ? t('Message {room}', { room: room.name })
            : t('Message')
}

// The open room was renamed: the placeholder says its new name, and what you're writing
// stays as it is
export function renamed() {
  if (ui) ui.input.placeholder = placeholderOf(room)
}

export function setRoom(next) {
  const before = room
  const moved = (before?.id || null) !== (next?.id || null)
  // an edit open in the room you leave closes, its draft kept for when you come back
  if (moved) editor?.leave()
  room = next
  if (!ui) return
  // each room has its own draft, kept as it was typed: the one of the room you go to
  // comes back, and so does a message that never reached the worker
  if (moved) {
    ui.input.value = draftOf(next)
    restored = ui.input.value || null
    autosize()
  }
  // A video message being recorded, or waiting for Send, stays with the room it was made for
  // (the panel names it); with no room (logged out, the room gone) it's thrown away, unsent
  if (!room) cancelRecorder()
  else if (!isRecorderBusy()) closeRecorder()
  // A room still coming over from another device of yours can't take messages yet, nor one
  // that said no to this device, nor one waiting for a member to let it in again
  ui.input.disabled = Boolean(room?.syncing || room?.refused || room?.waiting)
  ui.input.placeholder = placeholderOf(room)
  closePicker(false)
  clearReply()
  snapBar?.clear() // the note was about a voice message tried in the room before
  code?.reset()
  setMentionsRoom(room)
  setLinkRoom()
  // A secure room keeps nothing but its chat: no files, no voice or video messages
  const secure = !!room?.secure
  ui.attach.hidden = secure
  ui.video.hidden = secure
  setGifs(!secure)
  ui.element.classList.toggle('composer--secure', secure)
  setAttachmentsRoom(secure || editor?.isEditing() ? null : room)
  // an edit kept for the room you come to opens again (its message may still be edited)
  if (moved && room) {
    restorable = !editor?.restore()
  }
  syncAction()
}

// the edit of one of your messages opens in this composer: a reply it held goes, and so do
// the picker and a panel; the message flashes in the list
function startEdit(message) {
  if (!ui || !room) return false
  closePicker(false)
  clearReply()
  restorable = false
  return editor.start(message)
}

// Whether Up arrow is the edit's: the field empty (a space is text), nothing open over it, no
// reply, no recording, and no edit already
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

// What a message adds to its text: the message it answers, the people it mentions
function extrasFor(text) {
  const extras = {}
  const reply = replyTo(room)
  if (reply) extras.reply = reply
  const mentions = text ? mentionsIn(text) : []
  if (mentions.length > 0) extras.mentions = mentions
  const preview = previewFor(room, text) // the card of its link, made before it's sent
  if (preview) extras.preview = preview
  return extras
}

function sendSticker({ id, label }) {
  if (!room) return
  const reply = replyTo(room)
  bus.send('add-message', { roomId: room.id, text: label, sticker: id, ...(reply && { reply }) })
  clearReply()
  closePicker(true)
}

function syncAction() {
  held?.paint() // the text may have changed by code (a draft, a pick, a send)
  // while editing the round button is Save (never the mic), off while there is nothing it
  // could save: an empty text message (delete it instead), or a text over the limit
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
    // what codeinput.js gives it: ⌘↩ while the draft holds a block, else none
    wasSave = false
    if (code?.isCode()) ui.action.setAttribute('title', t('Send ({key})', { key: KEYS.send }))
    else ui.action.removeAttribute('title')
  }
  const ready = ui.input.value.trim().length > 0 || hasAttachments()
  const voice = voiceState()
  const stop = voice === 'recording'
  ui.action.classList.toggle('composer__action--stop', stop)
  // while a voice message records, the stop is the standard's solid red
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

// Whether the mic may start a voice message now: nothing typed or attached, a room that keeps
// them (not a secure one) and takes messages
function mayRecord() {
  if (!room || room.secure || ui.input.disabled || voiceState() !== 'idle') return false
  if (editor?.isEditing()) return false // the mic never shows while editing
  return !ui.input.value.trim() && !hasAttachments()
}

async function micFailed(err) {
  // a snap without its microphone plug says how to turn it on, over the field
  if (unavailable(err) && (await snapBar.check(['microphone']))) return
  // the place to allow it is named only on the systems that have it (media/denied.js)
  showTip(
    ui.action,
    err.name === 'NotAllowedError' ? micDenied() : t("Couldn't open the microphone.")
  )
}

// measured only while the field is on screen (ui/grow.js); off screen (a room opened
// behind the lock or Settings, a muted room's form) it keeps its one row, and is measured again as
// it shows or its width changes
function autosize() {
  const input = ui.input
  // What is typed goes in its own direction; empty, the field follows the app's
  if (input.value) input.setAttribute('dir', 'auto')
  else input.removeAttribute('dir')
  code?.sync() // a draft with a block is in mono, and grows twice as high
  const max = code?.isCode() ? 320 : 160
  const height = fit(input, max)
  // a draft in code that fits shows no scrollbar: one beside the mirror would move its lines
  input.style.overflowY = code?.isCode() && height <= max ? 'hidden' : ''
  ui.element.classList.toggle('composer--tall', height > 44)
  code?.sync() // the mirror follows the field's new height and scroll
}

function signalTyping() {
  if (!room || settings.get('typing') === false || !ui.input.value.trim()) return
  const now = Date.now()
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

// Before a composer's button (the room's or a thread's) opens something, a panel, Attach's menu
// or a voice message: the panel open now closes (panels.js), and so does a menu still open (a
// hold on the camera button clicks nowhere else). A video message recording or waiting for Send
// keeps its panel: then `button` says so and nothing opens. Returns whether it may open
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
  if (lent) closePicker(false) // a thread's composer had it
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
  ui.emoji.setAttribute('aria-expanded', 'true') // the picker's one door
  ui.emoji.setAttribute('aria-pressed', 'true')
  ui.element.classList.add('composer--picking')
  focusPickerSearch()
}

// The picker for a thread's composer: the same one, moved into its form for as long as it
// is open and doing what that composer says. `callbacks` are mountPicker's. Returns
// { toggle(tab), close(), isOpen() }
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
