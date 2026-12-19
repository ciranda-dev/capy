// A thread, in the room's side panel: the message it hangs from on top, its replies under it, and a composer of its own.
// A reply is a message of the room like any other (signed, sealed with its own key, deletable, replicated), tied to the
// thread's first message; the room's list doesn't show it unless "Also send to the room" was on. Bubbles, reactions and
// the menu are the room list's own (messages.js); the composer is a smaller one: text, emoji and stickers (the room's
// one picker, lent for as long as it is open), mentions, files and code (codeinput.js: the format bar, Attach's Code
// block row, "Paste as code"). Nothing here moves when a reply arrives: the head and the composer are fixed, and only
// the middle scrolls. Your replies (and the first message, when it is yours) are edited in this composer (editing.js),
// from their More menu, E on them, or Up arrow in its empty field.
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { icon } from '../../ui/icons.js'
import { toast } from '../../ui/toast.js'
import { t } from '../../i18n.js'
import { h, iconButton } from './dom.js'
import { timeOf } from './format.js'
import { startsGroup, threadsOf, setThreadRead, isBlocked } from './state.js'
// still loaded here, so every module loads in the order it did
import './messages.js'
import { reactionRow, openReactions } from './reactions.js'
import { createMentions } from './mentions.js'
import { pickerFor, makeWay } from './composer.js'
import { pendingRows, onSendsChange, sendFiles } from './files.js'
import { sizeOf } from './incoming.js'
import { showMenu } from './popups.js'
import { saveDraft, sending, arrived, draftOf } from './drafts.js'
import { bindCode, KEYS } from './codeinput.js'
import { showTip } from '../../ui/soon.js'
import { attempt, listOf, report, safely } from '../../safe.js'
import { brokenItem } from '../../ui/broken.js'
import { BYTES, TEXT } from '../../limits.js'
import { limitField } from '../../ui/limit.js'
import { fit, watch } from '../../ui/grow.js'
import { createEditor } from './editing.js'
import { onTranslations } from './translate.js'
import { newestEditable, mayEdit } from './edit-rules.js'
import { bubble, groupFor, editedMeta, editedInline } from './bubble.js'
import { menuItems } from './messagemenu.js'

let ui = null
let current = null // the room whose thread is open
let open = null // { roomId, rootId } while the panel shows a thread
let drawn = null // the thread the middle was last drawn for, to open it at the bottom
let target = null // the message the toolbar is on
let restored = null // an unsent reply put back in the composer, until the room shows it
let workerAway = false // the worker stopped and main is starting it again
let restorable = false // the thread just opened, and an edit kept for it may open again

// callbacks: { close(), read() } (read: the thread was read here, the room's list says so)
export function mountThread(element, callbacks) {
  const title = h('h2', { class: 'members__title' }, t('Thread'))
  const count = h('span', { class: 'members__count' })
  const closeButton = iconButton('x', t('Close thread'))
  const content = h('ol', { class: 'thread__content', 'aria-label': t('Replies') })
  const scroll = h('div', { class: 'thread__scroll' }, content)
  const tools = h(
    'div',
    { class: 'bubble-actions thread__tools', role: 'toolbar', 'aria-label': t('Message actions') },
    toolButton('smilePlus', t('React'), (button) => {
      if (current && target) openReactions(button, current, target)
    })
  )
  tools.hidden = true
  const more = toolButton('more', t('More'), (button) => {
    const message = messageOf(target)
    if (message) {
      showMenu(button, menuItems(message, { inThread: true, anchor: () => button }), {
        align: 'end'
      })
    }
  })
  more.setAttribute('aria-haspopup', 'menu')
  tools.append(more)

  // The composer
  const also = h('input', { type: 'checkbox', class: 'check thread-also__box' })
  const alsoLabel = h(
    'label',
    { class: 'check-row thread-also' },
    also,
    h('span', {}, t('Also send to the room'))
  )
  const input = h('textarea', {
    class: 'composer__input',
    rows: '1',
    placeholder: t('Reply'),
    'aria-label': t('Reply in thread'),
    autocomplete: 'off'
  })
  const attach = h(
    'button',
    {
      type: 'button',
      // The room's composer's buttons, the same classes and sizes
      class: 'btn btn--icon btn--round btn--quiet composer__icon',
      'aria-label': t('Attach'),
      title: t('Attach'),
      'aria-haspopup': 'menu'
    },
    icon('paperclip')
  )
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
  const send = h(
    'button',
    {
      type: 'submit',
      class:
        'btn btn--primary btn--icon btn--round btn--xl composer__action composer__action--send',
      'aria-label': t('Send')
    },
    h('span', { class: 'composer__action-icon composer__action-send' }, icon('send')),
    h('span', { class: 'composer__action-icon composer__action-save' }, icon('check'))
  )
  const write = h('div', { class: 'composer__write' }, input) // and the code's mirror
  const field = h('div', { class: 'composer__field' }, attach, write, emoji)
  // A reply is a message, 4096 at most: near it the row above the field says what is left
  const limit = h('span', {})
  const top = h('div', { class: 'thread-top' }, alsoLabel, limit)
  const held = limitField(input, TEXT.message, limit)
  const form = h('form', { class: 'composer composer--thread' }, top, field, send)
  const files = h('input', { type: 'file', multiple: true, hidden: true, tabindex: '-1' })
  const media = h('input', {
    type: 'file',
    multiple: true,
    accept: 'image/*,video/*',
    hidden: true,
    tabindex: '-1'
  })
  form.append(files, media)
  // Why there's no composer: the room's owner removed you, or muted you
  const note = h('p', { class: 'removed-note thread__note', hidden: true, role: 'status' })

  element.replaceChildren(
    h('div', { class: 'members__head' }, title, count, closeButton),
    scroll,
    note,
    form
  )
  closeButton.addEventListener('click', callbacks.close)
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) callbacks.close()
  })
  // E on one of your messages here edits it in this composer, as in the room's list
  content.addEventListener(
    'keydown',
    safely((event) => {
      const found = event.target?.closest?.('.bubble')
      if (!found || event.metaKey || event.ctrlKey || event.altKey) return
      if (String(event.key).toLowerCase() !== 'e') return
      const message = messageOf(found.dataset.id)
      if (!message || mayEdit(current, message) !== 'yes') return
      event.preventDefault()
      startEdit(message)
    })
  )
  ui = {
    element,
    count,
    scroll,
    content,
    tools,
    more,
    input,
    form,
    also,
    attach,
    emoji,
    note,
    files,
    held
  }

  // Sending
  const mentions = createMentions(form, input, () => current)
  ui.mentions = mentions
  // after the mention list's keys
  ui.code = bindCode(form, input, { write, field, send, strip: true, bar: true })
  // An edit of your reply, in the edit bar over this field
  const editor = createEditor({
    form,
    field,
    input,
    held,
    room: () => current,
    thread: () => open?.rootId || null,
    mentions,
    note: null,
    links: null, // a thread's composer makes no link cards; an edit keeps the one it had
    blocked: [attach],
    changed: () => {
      also.disabled = editor.isEditing() // what it was sent to doesn't change
      autosize()
      syncSave()
    },
    flash: (id) => flash(id),
    away: () => workerAway
  })
  ui.editor = editor
  function syncSave() {
    const editing = editor.isEditing()
    send.classList.toggle('composer__action--save', editing)
    send.classList.toggle('is-busy', editing && editor.isSaving())
    const off = editing && (editor.state() === 'empty' || !held.ok() || editor.isSaving())
    if (off) send.setAttribute('aria-disabled', 'true')
    else send.removeAttribute('aria-disabled')
    send.setAttribute('aria-label', editing ? t('Save') : t('Send'))
    if (editing) send.setAttribute('title', t('Save (↩)'))
    else if (!ui.code?.isCode()) send.removeAttribute('title')
    if (editing) editor.paint()
  }
  function startEdit(message) {
    if (!open || !current) return false
    picker.close()
    return editor.start(message)
  }
  // The message's More menu, or the right-click menu, in this panel (messages.js)
  events.on(
    'edit-message',
    safely(({ roomId, id, thread } = {}) => {
      if (!thread || !open || !current || current.id !== roomId) return
      const message = messageOf(id)
      if (message && (message.id === open.rootId || message.thread === open.rootId)) {
        startEdit(message)
      }
    })
  )
  // Measured again as the panel shows and as its width changes (ui/grow.js)
  watch(write, autosize)
  const extras = () => {
    const extra = { thread: open.rootId }
    if (also.checked) extra.also = true
    return extra
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (editor.isEditing()) {
      editor.submit()
      return
    }
    const text = input.value.trim()
    if (!text || !open || !current) return
    if (!held.ok()) return input.focus() // it stays as typed, and the line says by how much
    // Nothing would reach a worker that is away: the reply stays, and so does its draft
    if (workerAway) {
      showTip(input, t('Reconnecting…'))
      return
    }
    const found = mentions.mentionsIn(text)
    bus.send('add-message', {
      roomId: open.roomId,
      text,
      ...extras(),
      ...(found.length > 0 && { mentions: found })
    })
    sending(current, text, open.rootId) // kept until the room shows it
    restored = null
    mentions.reset()
    input.value = ''
    held.paint()
    autosize()
    picker.close()
    input.focus()
  })
  input.addEventListener('input', () => {
    restorable = false
    if (editor.typed()) {
      autosize()
      syncSave()
      return
    }
    autosize()
    if (open && current) saveDraft(current, input.value, open.rootId) // through a reload
    restored = null
  })
  for (const type of ['worker-reconnecting', 'worker-gave-up']) {
    events.on(type, () => (workerAway = true))
  }
  // A reply kept as unsent that the room now shows was sent: let go of it
  bus.on('messages', ({ roomId, messages }) => {
    if (!open || !current || current.id !== roomId) return
    if (restorable) {
      queueMicrotask(
        safely(() => {
          if (restorable && editor.restore()) restorable = false
        })
      )
    }
    const text = arrived(current, messages, open.rootId)
    if (text !== null && restored === text && input.value === text) {
      input.value = ''
      restored = null
      saveDraft(current, '', open.rootId)
      autosize()
    }
  })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      form.requestSubmit()
    }
    if (event.key === 'Escape' && picker.isOpen()) {
      event.stopPropagation()
      picker.close()
    } else if (event.key === 'Escape' && editor.isEditing()) {
      // the edit goes, and the thread stays open
      event.preventDefault()
      event.stopPropagation()
      editor.end()
    } else if (upToEdit(event)) {
      const replies = listOf(current?.history).filter((message) => message?.thread === open.rootId)
      const message = newestEditable(current, replies)
      if (message) {
        event.preventDefault()
        startEdit(message)
      }
    }
  })
  // Up arrow in the empty field edits your newest reply in this thread
  function upToEdit(event) {
    if (event.key !== 'ArrowUp' || event.defaultPrevented || event.isComposing) return false
    if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false
    return !!open && !!current && input.value === '' && !editor.isEditing() && !picker.isOpen()
  }

  // The picker: emoji at the caret, a sticker straight into the thread
  const picker = pickerFor(form, {
    pick: (char) => {
      const start = input.selectionStart ?? input.value.length
      const end = input.selectionEnd ?? input.value.length
      input.setRangeText(char, start, end, 'end')
      input.dispatchEvent(new Event('input'))
      input.focus()
    },
    sticker: ({ id, label }) => {
      if (!open) return
      bus.send('add-message', { roomId: open.roomId, text: label, sticker: id, ...extras() })
      picker.close()
      input.focus()
    },
    close: () => {
      picker.close()
      input.focus()
    },
    room: () => null // there are no GIFs in a thread
  })
  const sync = () => {
    emoji.setAttribute('aria-expanded', String(picker.isOpen()))
    emoji.setAttribute('aria-pressed', String(picker.isOpen()))
  }
  // One composer panel at a time (panels.js): the room's camera panel closes, unless it holds a
  // video message
  emoji.addEventListener('click', () => {
    if (picker.isOpen() || makeWay('picker', emoji)) picker.toggle('Emoji')
    sync()
  })
  document.addEventListener('click', (event) => {
    if (!picker.isOpen()) return
    const lent = document.querySelector('.composer--thread .picker')
    if (lent?.contains(event.target) || emoji.contains(event.target)) return
    picker.close()
    sync()
  })

  // Files go as soon as they're picked, with what's written as their caption
  attach.addEventListener('click', () => {
    // Files aren't edited: they wait for the edit's end
    if (editor.isEditing()) {
      showTip(attach, t('Finish editing first'))
      return
    }
    if (!makeWay('attach', attach)) return
    const choose = (chooser) => () => {
      attach.focus()
      chooser.click()
    }
    const menu = showMenu(attach, [
      { label: t('Photos and videos'), run: choose(media) },
      { label: t('File'), run: choose(files) },
      { separator: true },
      { label: t('Code block'), hint: KEYS.block, run: () => ui.code.insertBlock() }
    ])
    const top = field.getBoundingClientRect().top - menu.offsetHeight - 6
    menu.style.top = Math.max(8, top) + 'px'
  })
  for (const chooser of [files, media]) {
    chooser.addEventListener('change', () => {
      const picked = [...chooser.files]
      chooser.value = ''
      // A file of any size (over BYTES.file a big one, which the disk's room holds). A caption is a message's text
      if (!open || !current || picked.length === 0 || !held.ok() || editor.isEditing()) return
      sendFiles(current, picked, input.value.trim(), extras())
      input.value = ''
      saveDraft(current, '', open.rootId) // the caption went with the files
      autosize()
    })
  }
  // A paste of an image is a file too. A big file is read by its path, so a pasted one
  // over BYTES.file can't be one (the room's composer says the same in its tray)
  input.addEventListener('paste', (event) => {
    const all = [...(event.clipboardData?.files || [])]
    if (all.length === 0 || !open || !current || current.secure || !held.ok()) return
    if (editor.isEditing()) return // the text pastes; files wait for the edit's end
    if (!event.clipboardData.getData('text/plain')) event.preventDefault()
    const pasted = all.filter(
      (file) => file.size <= BYTES.file || window.bridge.pathForFile?.(file)
    )
    for (const file of all.filter((other) => !pasted.includes(other))) {
      const size = sizeOf(BYTES.file)
      toast(
        t('{name} is over {size}, which only a file on this computer can be.', {
          name: file.name,
          size
        })
      )
    }
    if (pasted.length === 0) return
    sendFiles(current, pasted, input.value.trim(), extras())
    input.value = ''
    saveDraft(current, '', open.rootId) // the caption went with the files
    autosize()
  })

  // The toolbar follows the pointer, as the room list's does
  content.addEventListener(
    'mouseover',
    safely((event) => {
      const found = event.target.closest('.bubble')
      if (found && !found.contains(tools)) placeTools(found)
    })
  )
  content.addEventListener(
    'focusin',
    safely((event) => {
      const found = event.target.closest('.bubble')
      if (found) placeTools(found)
    })
  )
  scroll.addEventListener('mouseleave', () => {
    tools.hidden = true
  })
  onSendsChange(
    safely(() => {
      if (open && current) draw(current)
    })
  )
  // A translation came, or went, under a message here
  onTranslations(
    safely(() => {
      if (open && current) draw(current)
    })
  )
  window.addEventListener(
    'focus',
    safely(() => {
      if (open && current) markRead(current)
    })
  )
  ui.read = callbacks.read
  ui.picker = picker
}

// The message being edited, flashed where it is in the panel
function flash(id) {
  const found = [...ui.content.querySelectorAll('.bubble')].find((item) => item.dataset.id === id)
  if (!found) return
  attempt(() => found.scrollIntoView({ block: 'nearest' }))
  found.classList.remove('bubble--flash')
  void found.offsetWidth // restart the animation
  found.classList.add('bubble--flash')
}

function toolButton(name, label, run) {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--sm btn--icon btn--quiet bubble-actions__btn',
      'aria-label': label,
      title: label
    },
    icon(name)
  )
  button.addEventListener(
    'click',
    safely((event) => {
      event.stopPropagation()
      run(button)
    })
  )
  return button
}

function messageOf(id) {
  return listOf(current?.history).find((message) => message?.id === id) || null
}

// Measured only while the field is on screen (ui/grow.js): the panel closed, or the form
// hidden in a room that muted you, it keeps its one row
function autosize() {
  const input = ui.input
  ui.held.paint() // after every change by code too
  ui.code?.sync() // a draft with a block is in mono, and grows twice as high
  const max = ui.code?.isCode() ? 240 : 120
  const height = fit(input, max)
  // a draft in code that fits shows no scrollbar: one beside the mirror would move its lines
  input.style.overflowY = ui.code?.isCode() && height <= max ? 'hidden' : ''
  ui.form.classList.toggle('composer--tall', height > 44)
  ui.code?.sync()
}

function placeTools(found) {
  target = found.dataset.id
  const message = messageOf(target)
  if (!message || message.deleted || message.locked) {
    ui.tools.hidden = true
    return
  }
  ui.more.hidden = menuItems(message, { inThread: true }).length === 0
  const box = found.getBoundingClientRect()
  const around = ui.content.getBoundingClientRect()
  ui.tools.hidden = false
  const width = ui.tools.offsetWidth
  const mine = found.classList.contains('bubble--mine')
  const left = mine ? box.left - around.left - width + 24 : box.right - around.left - 24
  ui.tools.style.top = Math.max(0, box.top - around.top - 18) + 'px'
  ui.tools.style.left = Math.max(0, Math.min(left, around.width - width)) + 'px'
}

// The thread of the message `rootId`, in `room`: the panel shows it (chat.js shows the panel)
export function showThread(room, rootId) {
  try {
    openThread(room, rootId)
  } catch (err) {
    report(err)
  }
}

function openThread(room, rootId) {
  if (!ui) return
  const changed = !open || open.roomId !== room.id || open.rootId !== rootId
  if (changed) ui.editor.leave() // its draft stays for when it opens again
  current = room
  open = { roomId: room.id, rootId }
  if (changed) {
    drawn = null
    ui.also.checked = false
    ui.input.value = draftOf(room, rootId) // what was being written in this thread
    restored = ui.input.value || null
    ui.mentions.reset()
    ui.code.reset()
    ui.picker.close()
    autosize()
  }
  draw(room)
  // An edit kept for this thread opens again while its message may still be edited
  if (changed) restorable = !ui.editor.restore()
  ui.input.focus()
}

export function closeThread() {
  ui?.editor.leave()
  open = null
  drawn = null
  ui?.picker.close()
  if (ui) ui.tools.hidden = true
}

// The first message of the open thread, or null when none is open
export function openThreadId(room = null) {
  return open && (room === null || open.roomId === room.id) ? open.rootId : null
}

// Something in the room changed: the thread, if it's open, is drawn again
export function renderThread(room) {
  try {
    if (!open || open.roomId !== room?.id) return
    current = room
    draw(room)
  } catch (err) {
    report(err)
  }
}

function markRead(room) {
  if (!document.hasFocus() || !ui.element.offsetParent) return
  const replies = listOf(threadsOf(room).get(open.rootId)?.replies)
  const newest = replies[replies.length - 1]
  if (newest && setThreadRead(room, open.rootId, newest.id)) ui.read?.()
}

// A throw outside the replies keeps what the panel had (a line when it had none)
function draw(room) {
  try {
    drawThread(room)
  } catch (err) {
    report(err)
    if (ui && ui.content.children.length <= 1) {
      ui.content.prepend(brokenItem('li', 'thread__empty'))
    }
  }
}

function drawThread(room) {
  if (!ui || !open) return
  const root = messageOf(open.rootId)
  const thread = threadsOf(room).get(open.rootId)
  const count = listOf(thread?.replies).length
  ui.count.textContent =
    count === 0 ? '' : count === 1 ? t('1 reply') : t('{count} replies', { count })

  // Why you can't write here, as the room's composer says it
  const removed = room.banned
  const muted = !removed && room.chatMuted
  ui.form.hidden = removed || muted
  ui.note.hidden = !(removed || muted)
  ui.note.replaceChildren(
    icon(removed ? 'x' : 'micOff'),
    removed
      ? t('You were removed from this room. You can still read what was said here.')
      : t('You’re muted in this room. You can still read it, and write again once you’re unmuted.')
  )
  const blocked = Boolean(room.syncing || room.refused || room.waiting)
  ui.input.disabled = blocked
  ui.attach.hidden = !!room.secure // a secure room keeps no files
  ui.input.placeholder = room.secure ? t('Reply in the secure room') : t('Reply')

  const scroll = ui.scroll
  const first = drawn !== open.rootId
  const stuck = first || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60
  const rows = []
  if (!root) {
    rows.push(h('li', { class: 'thread__empty' }, t('This message isn’t on this device yet.')))
  } else {
    rows.push(attempt(() => oneGroup(room, root), null) ?? brokenItem('li', 'thread__empty'))
    // Everything that hangs from it, the deleted ones too ("Message deleted"), as the room's
    // list shows them; the count above is the replies that are left
    const replies = listOf(room.history).filter(
      (message) =>
        message &&
        typeof message === 'object' &&
        message.thread === open.rootId &&
        !attempt(() => isBlocked(room, message), false)
    )
    rows.push(
      h(
        'li',
        { class: 'thread__divider', role: 'separator' },
        h(
          'span',
          {},
          count === 0
            ? t('No replies yet')
            : count === 1
              ? t('1 reply')
              : t('{count} replies', { count })
        )
      )
    )
    let previous = null
    let group = null
    for (const reply of replies) {
      // one reply that can't be drawn is a line in its place; the others still draw
      try {
        if (!group || startsGroup(previous, reply)) {
          group = groupFor(reply)
          rows.push(group.element)
        }
        // Your edited reply that isn't its group's last says Edited in its bubble; the
        // last one says it under the group, by its time
        if (previous?.mine && group.last === previous) editedInline(group.lastBubble, previous)
        const drawnBubble = bubble(reply, { inThread: true })
        group.stack.append(drawnBubble)
        const reactions = reply.deleted || reply.locked ? null : reactionRow(room, reply)
        if (reactions) group.stack.append(reactions)
        if (reply.mine) group.meta.replaceChildren(timeOf(reply.at), ...editedMeta(reply))
        group.last = reply
        group.lastBubble = drawnBubble
        previous = reply
      } catch (err) {
        report(err)
        if (group) group.stack.append(brokenItem('div', 'bubble'))
        else rows.push(brokenItem('li', 'thread__empty'))
      }
    }
    rows.push(...attempt(() => pendingRows(room, open.rootId), []))
    if (replies.length === 0) {
      rows.push(
        h(
          'li',
          { class: 'thread__empty' },
          // a reply is a message of the room that everyone in it gets (an older app shows
          // it in the room as a plain reply): only where it shows is the thread's
          t(
            'Write the first reply. It shows here and not among the room’s messages, unless you also send it there. Everyone in the room can read it.'
          )
        )
      )
    }
  }
  const top = scroll.scrollTop
  ui.content.replaceChildren(...rows, ui.tools)
  ui.tools.hidden = true
  // At the bottom it follows what comes; reading further up, what comes lands below and nothing
  // on screen moves
  scroll.scrollTop = stuck ? scroll.scrollHeight : top
  drawn = open.rootId
  markRead(room)
}

// A message with its author, as one group of the room's list: the thread's first message
function oneGroup(room, message) {
  const group = groupFor(message)
  group.stack.append(bubble(message, { inThread: true }))
  const reactions = message.deleted || message.locked ? null : reactionRow(room, message)
  if (reactions) group.stack.append(reactions)
  if (message.mine) group.meta.replaceChildren(timeOf(message.at), ...editedMeta(message))
  group.element.classList.add('thread__root')
  return group.element
}
