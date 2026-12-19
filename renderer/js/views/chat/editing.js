// Editing a message, in the composer it was written from: the room's, or a thread's. Edit (the More menu, E on the
// message, Up arrow in an empty composer, the right-click menu) puts an edit bar in the reply bar's slot and the
// message's text in the field; Enter saves, Esc or × cancels, and the bar's second line says what an older Capy does
// with it. Save asks the worker (edit-message): the bubble shows the new text once the room's log has it, as a sent
// message appears, and the bar closes when the worker says it's in (message-edited), or stays with the worker's reason
// when it refuses. Nothing is edited here: what is decided is the worker's, and every device's apply decides it again
// (edit-rules.js says what is offered). What was being written before the edit is kept as the composer's draft and
// comes back when the edit ends either way; the edit itself is a draft of its own (drafts.js), through a reload and an
// update's restart, reopened when its room shows again while its message may still be edited.
import * as bus from '../../bus.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'
import { attempt, listOf, safely } from '../../safe.js'
import { draftOf, saveDraft, saveEdit, editOf } from './drafts.js'
import { firstLink } from './linkpreview.js'
import {
  mayEdit,
  editKind,
  isCaption,
  saveOf,
  mentionSeeds,
  keptPreview,
  editRequest,
  editDraftOf,
  editDraftValue
} from './edit-rules.js'

const editors = new Set()

// The worker's answers: the edit is in the room's log (the one composer that asked closes its
// bar), or it was refused (the composer still waiting in that room says why)
bus.on(
  'message-edited',
  safely((answer) => {
    for (const editor of [...editors]) if (editor.answered(answer)) break
  })
)
bus.on(
  'error',
  safely((answer) => {
    if (answer?.request !== 'edit-message') return
    for (const editor of [...editors]) if (editor.refused(answer)) break
  })
)
// What the room has changed (a message deleted meanwhile): heard after chat.js stored it
bus.on('messages-changed', (frame) =>
  queueMicrotask(
    safely(() => {
      for (const editor of [...editors]) editor.changed(frame?.roomId)
    })
  )
)

const KEYS_LINE = () => t('Enter saves · Shift+Enter adds a line · Esc cancels.')
const OLDER = () => t('Someone on a Capy before 1.0.21 keeps seeing the first text.')
const EMPTY = () => t('To remove the message, delete it')

// host: { form, field, input, held (its limit, ui/limit.js), room(), thread() (the open thread's
// first message, or null), mentions ({ seed, mentionsIn, reset }), note (the line under the
// room's composer, or null), links (the room's link previews: { typed, settled, clear }, or null),
// blocked (the buttons that add files: off while editing), changed(editing) (the composer draws
// itself again), flash(id) (shows the message being edited), away() (the worker is away) }
export function createEditor(host) {
  const { form, field, input } = host
  let editing = null // { roomId, id, thread } while the field holds an edit
  let pending = null // { roomId, id } from Save until the worker answers
  let error = '' // what the worker said when it refused the last Save
  const titles = new Map() // the blocked buttons' own titles, given back after the edit

  const label = h('span', { class: 'edit-bar__label' })
  const keys = h('span', { class: 'edit-bar__keys' })
  const older = h('span', { class: 'edit-bar__older' })
  const empty = h('span', { class: 'edit-bar__empty', hidden: true })
  const refusal = h('span', { class: 'edit-bar__error', hidden: true })
  const sub = h('span', { class: 'edit-bar__sub' }, keys, ' ', older, empty, refusal)
  const cancel = h(
    'button',
    { type: 'button', class: 'btn btn--sm btn--icon btn--quiet edit-bar__cancel' },
    icon('x')
  )
  const bar = h(
    'div',
    { class: 'edit-bar', hidden: true, role: 'status' },
    h('span', { class: 'edit-bar__icon', 'aria-hidden': 'true' }, icon('edit')),
    h('span', { class: 'edit-bar__body' }, label, sub),
    cancel
  )
  form.insertBefore(bar, field)
  bar.hidden = true // the property too, whatever reads it
  empty.hidden = true
  refusal.hidden = true
  cancel.addEventListener(
    'click',
    safely(() => {
      end()
      input.focus()
    })
  )
  // the line under the room's composer says the edit's keys in the encrypted note's place (the code block's own while
  // the caret is in one: composer-field.css)
  const line = host.note
    ? h('span', { class: 'composer-edit is-off', 'aria-live': 'polite' })
    : null
  if (line) host.note.append(line)

  function roomNow() {
    const room = attempt(() => host.room(), null)
    return room && editing && room.id === editing.roomId ? room : null
  }

  function messageNow(room = roomNow()) {
    if (!room || !editing) return null
    return listOf(room.history).find((message) => message?.id === editing.id) || null
  }

  function paint() {
    const on = editing !== null
    bar.hidden = !on
    form.classList.toggle('composer--editing', on)
    host.note?.classList.toggle('composer-note--editing', on)
    for (const button of listOf(host.blocked)) {
      if (!button) continue
      if (on) {
        if (!titles.has(button)) titles.set(button, button.getAttribute('title'))
        button.setAttribute('aria-disabled', 'true')
        button.setAttribute('title', t('Finish editing first'))
      } else if (titles.has(button)) {
        button.removeAttribute('aria-disabled')
        const title = titles.get(button)
        if (title === null) button.removeAttribute('title')
        else button.setAttribute('title', title)
        titles.delete(button)
      }
    }
    if (line) line.classList.toggle('is-off', !on)
    if (!on) return
    const message = messageNow()
    // in a thread's composer, a reply in it (its first message is a message of the room)
    const reply = !!editing.thread && message?.thread === editing.thread
    const kind = message ? editKind(message, { thread: reply }) : 'message'
    label.textContent =
      kind === 'caption'
        ? t('Editing the caption')
        : kind === 'reply'
          ? t('Editing your reply')
          : t('Editing your message')
    cancel.setAttribute('aria-label', t('Cancel editing'))
    cancel.setAttribute('title', t('Cancel editing'))
    const blank = !!message && saveOf(message, input.value.trim()) === 'empty'
    keys.textContent = KEYS_LINE()
    older.textContent = OLDER()
    // a thread's composer has no line under it: its bar says why Save is off
    empty.textContent = EMPTY()
    empty.hidden = !blank || !!line || !!error
    keys.hidden = !!error || (blank && !line)
    older.hidden = !!error
    refusal.hidden = !error
    refusal.textContent = error ? t("Couldn't save the edit: {reason}", { reason: t(error) }) : ''
    if (line) {
      line.textContent = blank ? EMPTY() : t('Editing · ↩ saves · ⇧↩ adds a line · esc cancels')
    }
  }

  // The edit of `message` opens: the bar, its text in the field (the caption for a file
  // message), the caret at its end. What the field held is the composer's draft already (it is
  // kept as it is typed) and comes back when the edit ends. Returns whether it opened
  function start(message, text = null) {
    const room = attempt(() => host.room(), null)
    if (!room || mayEdit(room, message) !== 'yes' || pending) return false
    const thread = attempt(() => host.thread(), null) || null
    editing = { roomId: room.id, id: message.id, thread }
    error = ''
    input.value = typeof text === 'string' ? text : message.text || ''
    attempt(() => input.setSelectionRange(input.value.length, input.value.length))
    host.mentions?.seed(mentionSeeds(message))
    host.links?.clear()
    // its draft is kept from the first change on (typed): nothing is kept of a text left as it was
    paint()
    host.changed?.(true)
    attempt(() => host.flash?.(message.id))
    input.focus()
    return true
  }

  // The edit ends (saved, unchanged, cancelled, its message gone): the bar goes, and the field
  // gets back what was being written before it (or, with `keep`, holds on to the edit's text)
  function end({ keep = false } = {}) {
    if (!editing) return
    const room = attempt(() => host.room(), null)
    const was = editing
    editing = null
    pending = null
    error = ''
    if (room?.id === was.roomId) {
      saveEdit(room, '', was.thread)
      if (keep) saveDraft(room, input.value, was.thread)
      else input.value = draftOf(room, was.thread)
    }
    host.mentions?.reset()
    host.links?.clear()
    paint()
    host.changed?.(false)
  }

  // Enter, or the Save button. Returns whether the composer's submit was the edit's
  async function submit() {
    if (!editing) return false
    if (pending) return true // a second Enter while the worker answers does nothing
    const room = roomNow()
    const message = messageNow(room)
    if (!room || !message) {
      end({ keep: true })
      return true
    }
    // as any message: nothing is cut, and the line under the composer says by how much
    if (host.held && !host.held.ok()) {
      input.focus()
      return true
    }
    const text = input.value.trim()
    const what = saveOf(message, text)
    if (what === 'empty') {
      input.focus()
      return true
    }
    if (what === 'unchanged') {
      end()
      input.focus()
      return true
    }
    if (attempt(() => host.away?.(), false)) {
      showTip(input, t('Reconnecting…'))
      return true
    }
    error = ''
    const asked = { roomId: room.id, id: message.id }
    pending = asked
    paint()
    host.changed?.(true)
    // an edit goes as a send does. A link the message had keeps its card; a new one gets the card the sender's worker
    // makes for it (only with Link previews on, never in a secure room: linkpreview.js), waited for while it is on its way;
    // no link, no card
    const link = firstLink(text)
    let preview = keptPreview(message, link)
    if (!preview && link && host.links && link !== firstLink(message.text || '')) {
      preview = await host.links.settled(room, text)
    }
    if (pending !== asked) return true // cancelled while the card came
    const mentions = attempt(() => host.mentions?.mentionsIn(text), []) || []
    bus.send('edit-message', editRequest(room, message, text, { mentions, preview }))
    return true
  }

  // The field changed while it holds an edit: kept as the edit's draft, and a link the message
  // didn't have looked at for its card
  function typed() {
    if (!editing) return false
    const room = roomNow()
    if (room) {
      const message = messageNow(room)
      if (message) saveEdit(room, editDraftValue(message, input.value), editing.thread)
      const link = firstLink(input.value)
      if (host.links && link && message && link !== firstLink(message.text || '')) {
        host.links.typed(room, input.value)
      } else host.links?.clear()
    }
    paint()
    return true
  }

  function answered(answer) {
    if (!pending || answer?.roomId !== pending.roomId || answer?.messageId !== pending.id) {
      return false
    }
    end()
    if (form.isConnected && !form.hidden) input.focus()
    return true
  }

  function refused(answer) {
    if (!pending || answer?.roomId !== pending.roomId) return false
    pending = null
    error = typeof answer.message === 'string' ? answer.message.slice(0, 300) : ''
    paint()
    host.changed?.(true)
    return true
  }

  // Something in `roomId` changed: the message being edited was deleted (by you elsewhere, or by
  // an admin), and the field keeps what you wrote as a plain draft
  function changed(roomId) {
    if (!editing || roomId !== editing.roomId) return
    const message = messageNow()
    if (message?.deleted) end({ keep: true })
    else paint()
  }

  // The composer goes to another room (or thread): the edit's bar goes, and its draft stays for
  // when it comes back. One whose Save is on its way went: it has nothing to come back to
  function leave() {
    if (!editing) return
    const room = attempt(() => host.room(), null)
    if (pending && room?.id === editing.roomId) saveEdit(room, '', editing.thread)
    editing = null
    pending = null
    error = ''
    host.mentions?.reset()
    paint()
  }

  // The composer shows a room (or a thread) again: an edit kept for it opens again while its
  // message may still be edited, and is let go of when it can't. One whose message isn't here
  // (yet) waits. Returns whether it opened
  function restore() {
    if (editing) return false
    const room = attempt(() => host.room(), null)
    if (!room) return false
    const thread = attempt(() => host.thread(), null) || null
    const kept = editDraftOf(editOf(room, thread))
    if (!kept) return false
    const message = listOf(room.history).find((item) => item?.id === kept.id)
    if (!message) return false
    if (mayEdit(room, message) !== 'yes') {
      saveEdit(room, '', thread)
      return false
    }
    return start(message, kept.text)
  }

  const editor = {
    start,
    end,
    submit,
    typed,
    answered,
    refused,
    changed,
    leave,
    restore,
    paint,
    isEditing: () => editing !== null,
    isSaving: () => pending !== null,
    editingId: () => editing?.id || null,
    // What Save would do with the field as it is: 'save', 'empty' or 'unchanged' (null: no edit)
    state() {
      const message = messageNow()
      return message ? saveOf(message, input.value.trim()) : null
    },
    caption: () => {
      const message = messageNow()
      return !!message && isCaption(message)
    }
  }
  editors.add(editor)
  return editor
}
