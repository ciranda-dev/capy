// What can be done with a message: its More menu, the right-click menu, deleting and freeing up
import * as bus from '../../bus.js'
import * as events from '../../events.js'
import { t } from '../../i18n.js'
import { h } from './dom.js'
import { attempt, safely } from '../../safe.js'
import { reactionsOf } from './reactions.js'
import { openWho } from './who.js'
import { Modal, modalHead, modalActions } from './modal.js'
import { canCopy, copyImage, copyText } from '../../copy.js'
import { blocksOf } from '../../code.js'
import { mayReportMessage } from '../../report-rules.js'
import { openReportAbuse } from '../../ui/report-abuse.js'
import { pollState } from '../../ballots.js'
import { pollText, isPoll, confirmClosePoll } from './roompoll.js'
import { mayEdit } from './edit-rules.js'
import { translationRows, translateNow, hideTranslation } from './translate.js'
import { translatable } from '../../translate-model.js'
import { isPinned } from './bubble.js'
import { room, ui } from './messages.js'

export function togglePin(id) {
  bus.send('pin', { roomId: room.id, messageId: id, pinned: !isPinned(id) })
}

export function mountContextMenu() {
  // The right-click menu (js/contextmenu.js) asks what the pointer is on. With text selected its
  // own Copy is the only one: two copies side by side read as the same thing
  events.on('context-menu', ({ element, items }) => {
    const bubble = element.closest?.('.bubble')
    if (!bubble) return
    const message = room?.history.find((item) => item.id === bubble.dataset.id)
    if (!message || message.deleted || message.locked) return
    const photo = element.closest('img')?.src || photoOf(message)
    if (mayEdit(room, message) === 'yes') {
      const inThread = !!bubble.closest('.thread')
      items.push({
        id: inThread ? 'edit-thread' : 'edit',
        label: t('Edit|message'),
        value: message.id
      })
    }
    if (message.text && !items.some((item) => item.id === 'copy')) {
      const value = isPoll(message)
        ? attempt(() => pollText(room, message), message.text)
        : message.text
      items.push({ id: 'copy-text', label: t('Copy text'), value })
    }
    if (photo) items.push({ id: 'copy-image', label: t('Copy image'), value: photo })
    const rows = translationRows(room, message, () => bubble)
    const ids = rows.length === 1 ? ['translate'] : ['untranslate', 'translate-to']
    rows.forEach((row, i) => items.push({ id: ids[i], label: row.label, value: message.id }))
  })
  // …and what was picked in it, which main sends back
  events.on(
    'context-command',
    safely(({ id, value } = {}) => {
      const message = room?.history.find((item) => item.id === value)
      if (!message) return
      if (id === 'edit' || id === 'edit-thread') {
        events.emit('edit-message', {
          roomId: room.id,
          id: message.id,
          thread: id === 'edit-thread'
        })
      } else if (id === 'translate') translateNow(room, message)
      else if (id === 'untranslate') hideTranslation(message.id)
      else if (id === 'translate-to') {
        const row = translationRows(room, message, () => bubbleOf(message.id)).find(
          (item) => item.haspopup
        )
        row?.run()
      }
    })
  )
}

export function menuItems(message, { inThread = false, anchor = () => ui.more } = {}) {
  const items = []
  // A message edited as many times as it can be keeps the row, off, saying why
  const edit = mayEdit(room, message)
  if (edit) {
    items.push({
      label: t('Edit|message'),
      hint: 'E',
      className: 'bubble-menu__edit',
      disabled: edit === 'max' ? t("Edited 10 times: that's the most for one message") : null,
      run: () => events.emit('edit-message', { roomId: room.id, id: message.id, thread: inThread })
    })
  }
  if (!inThread && !message.deleted && !message.locked) {
    items.push({
      label: t('Reply in thread'),
      hint: 'T',
      run: () => events.emit('open-thread', { roomId: room.id, id: message.thread || message.id })
    })
    items.push({
      label: isPinned(message.id) ? t('Unpin') : t('Pin'),
      hint: 'P',
      className: 'bubble-menu__pin',
      run: () => togglePin(message.id)
    })
  }
  if (translatable(room, message)) items.push(...translationRows(room, message, anchor))
  // A secure room has no copy: nothing leaves it
  if (canCopy() && !message.deleted && !message.locked) {
    if (isPoll(message)) {
      items.push({ label: t('Copy text'), run: () => copyText(pollText(room, message)) })
    } else if (message.text) {
      items.push({ label: t('Copy text'), run: () => copyText(message.text) })
    }
    const blocks = message.sticker || isPoll(message) ? [] : blocksOf(message.text)
    if (blocks.length === 1) {
      items.push({ label: t('Copy code'), run: () => copyText(blocks[0].text) })
    }
    const photo = photoOf(message)
    if (photo) items.push({ label: t('Copy image'), run: () => copyImage(photo) })
  }
  if (
    !inThread &&
    !message.deleted &&
    !message.locked &&
    reactionsOf(room, message.id).length > 0
  ) {
    items.push({ label: t('Reactions'), run: () => openWho(room, message.id) })
  }
  if (hasFilesHere(message)) {
    items.push({ label: t('Free up space on this device'), run: () => confirmFreeUp(message) })
  }
  // Whoever may delete the message removes its link card for everyone; anyone else hides it here
  if (message.preview && !message.deleted && !message.locked) {
    const ids = { roomId: room.id, messageId: message.id }
    if (message.mine || myRole() !== null) {
      items.push({ label: t('Remove preview'), run: () => bus.send('remove-preview', ids) })
    } else {
      items.push({ label: t('Hide preview'), run: () => bus.send('hide-preview', ids) })
    }
  }
  if (isPoll(message) && !message.deleted && !message.locked && !room.secure) {
    const state = pollState(room.id, message.id)
    if (state?.mayClose && !state.closed) {
      items.push({ label: t('Close poll'), run: () => confirmClosePoll(room, message) })
    }
  }
  if (mayReportMessage(room, message)) {
    const run = () =>
      openReportAbuse({
        room,
        key: message.from,
        name: room.members.get(message.from)?.name || t('Unnamed'), // never a #tag
        message,
        returnFocus: bubbleOf(message.id)
      })
    items.push({ label: t('Report|abuse'), run })
  }
  if (message.mine || myRole() !== null) {
    const run = () => confirmDelete(message)
    items.push({ label: t('Delete for everyone'), danger: true, run })
  }
  return items
}

// The room's owner, an admin or a moderator deletes anyone's message
function myRole() {
  const me = [...room.members.values()].find((member) => member.me)
  return me?.role || null
}

function hasFilesHere(message) {
  if (room.secure || message.removedHere) return false
  return message.files?.length > 0 || !!message.clip
}

function bubbleOf(id) {
  return document.querySelector('.bubble[data-id="' + window.CSS.escape(id) + '"]')
}

// The full picture once it has come, its preview before that
function photoOf(message) {
  const image = bubbleOf(message.id)?.querySelector('img.files-cell__img')
  if (image?.src) return image.src
  const file = message.files?.find((one) => /^image\//.test(one.type || ''))
  return file?.preview || null
}

function confirmFreeUp(message) {
  const roomId = room.id
  const modal = new Modal({ label: t('Free up space on this device') })
  const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
  const free = h(
    'button',
    { type: 'button', class: 'btn btn--primary', autofocus: true },
    t('Free up space')
  )
  cancel.addEventListener('click', () => modal.close())
  free.addEventListener('click', () => {
    bus.send('remove-files', { roomId, messageId: message.id })
    modal.close()
  })
  const notes = []
  if (message.mine) {
    notes.push(
      h(
        'p',
        { class: 'modal__note' },
        t(
          'You sent it: people who haven’t downloaded it yet can’t get it from you while it’s removed. You can download it again later if someone in the room still has it.'
        )
      )
    )
  }
  modal.open(
    h(
      'div',
      { class: 'modal__form modal__form--delete' },
      modalHead(
        t('Free up space on this device?'),
        t(
          'It’s removed from this device only. The message stays in the room for everyone, and you can download it again while someone who has it is online.'
        )
      ),
      ...notes,
      modalActions(cancel, free)
    )
  )
}

function confirmDelete(message) {
  const roomId = room.id
  const modal = new Modal({ label: t('Delete this message') })
  // A destructive dialog: Cancel has the focus, never the danger button
  const cancel = h(
    'button',
    { type: 'button', class: 'btn btn--quiet', autofocus: true },
    t('Cancel')
  )
  const remove = h('button', { type: 'button', class: 'btn btn--danger' }, t('Delete for everyone'))
  cancel.addEventListener('click', () => modal.close())
  remove.addEventListener('click', () => {
    bus.send('delete-message', { roomId, messageId: message.id })
    modal.close()
  })
  const notes = []
  if (!message.mine) {
    const role = myRole()
    const why =
      role === 'owner'
        ? t('You own this room, so you can delete anyone’s message.')
        : role === 'admin'
          ? t('You’re an admin here, so you can delete anyone’s message.')
          : t('You’re a moderator here, so you can delete anyone’s message.')
    notes.push(h('p', { class: 'modal__note' }, why))
  }
  if (isPoll(message)) {
    notes.push(
      h(
        'p',
        { class: 'modal__note' },
        t(
          'Deleting the poll destroys the key to its question and options on every device. Who voted and which option numbers they chose stay in the room’s history.'
        )
      )
    )
  }
  // An unsealed message has no key of its own to throw away
  if (!message.sealed) {
    notes.push(
      h(
        'p',
        { class: 'modal__note' },
        t(
          'It was sent before Capy could erase messages: it’s hidden for everyone, but its text stays in the room’s history on each device.'
        )
      )
    )
  }
  modal.open(
    h(
      'div',
      { class: 'modal__form modal__form--delete' },
      modalHead(
        t('Delete this message?'),
        t(
          'Everyone in the room sees “Message deleted” instead. Its key is thrown away, so no Capy can open it again; a copy someone saved outside Capy stays with them. This can’t be undone.'
        )
      ),
      ...notes,
      modalActions(cancel, remove)
    )
  )
}
